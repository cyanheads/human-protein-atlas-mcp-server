/**
 * @fileoverview One data file as a finished database: built under a temporary
 * name and renamed when it is complete, then only ever opened for reading.
 * @module services/index/index-file
 */

import { randomUUID } from 'node:crypto';
import { access, open, rename, rm } from 'node:fs/promises';
import { z } from '@cyanheads/mcp-ts-core';
import { openSqliteHandle, type SqliteHandle } from '@cyanheads/mcp-ts-core/mirror';
import { type LoadOptions, loadArchive } from './archive-loader.js';
import type { FileLoader } from './file-loaders.js';
import { errorCode, isDamage, openReadOnly, type ReadHandle } from './sqlite.js';
import { DISEASE_CONTROLS, INDEX_FILES, type IndexFile, PLASMA_PLATFORMS } from './types.js';

/** Raise it when a table or a stored value changes its form. It is part of the folder's name. */
export const LAYOUT_VERSION = '1';

/** What a finished file says about itself. */
export interface FileIdentity {
  readonly file: IndexFile;
  /** From `releaseKey`. */
  readonly release: string;
}

const json = <T extends z.ZodType>(schema: T) =>
  z
    .string()
    .transform((text, context): unknown => {
      try {
        return JSON.parse(text);
      } catch {
        context.addIssue('Not JSON.');
        return z.NEVER;
      }
    })
    .pipe(schema);

const MetaSchema = z.object({
  layout: z.literal(LAYOUT_VERSION),
  file: z.enum(INDEX_FILES),
  release: z.string(),
  rows: z.coerce.number().int(),
  /** As HPA sent it. */
  last_modified: z.string().optional(),
  /** Tissues or cancers, sorted. */
  names: json(z.array(z.string())).optional(),
  diseases: json(
    z.array(
      z.object({
        name: z.string(),
        class: z.string(),
        comparisons: z.array(
          z.object({ control: z.enum(DISEASE_CONTROLS), platform: z.enum(PLASMA_PLATFORMS) }),
        ),
      }),
    ),
  ).optional(),
});
export type FileMeta = z.infer<typeof MetaSchema>;

/** A loaded file, on disk or in memory. */
export interface OpenFile {
  readonly handle: ReadHandle;
  readonly meta: FileMeta;
}

/** A download, and what goes into its database. */
export interface Download extends Omit<LoadOptions, 'meta'> {
  readonly archive: Uint8Array;
  readonly etag?: string | undefined;
  readonly identity: FileIdentity;
  readonly lastModified?: string | undefined;
  readonly loader: FileLoader;
}

/**
 * A failed load is thrown away, so nothing waits for the disk, and the journal
 * stays in memory (`OFF` is ignored without an error: both drivers open files in
 * SQLite's defensive mode). A small cache that spills as it fills writes the
 * pages along the way. Without it they are all written by the commit, the one
 * step that can't give the event loop a turn.
 */
const LOAD_SETTINGS =
  'PRAGMA journal_mode = MEMORY; PRAGMA synchronous = OFF; PRAGMA cache_size = -16000; PRAGMA cache_spill = 1;';

/** Endings of a partial file and SQLite's side files for it, which macOS can leave behind after closing. */
const PARTIAL_ENDINGS = ['', '-journal', '-shm', '-wal'];

/**
 * Loads a download into a temporary file beside `path`, then gives it that name.
 * Two processes can do this at once, each with its own temporary file. A good file
 * that is there by then stays: on macOS a process on Bun can't go on reading one
 * that was replaced.
 *
 * @param replace Take the place of a good file too.
 * @throws {FileRefused} when the download fails a check.
 */
export async function buildIndexFile(
  path: string,
  download: Download,
  replace = false,
): Promise<void> {
  const partial = `${path}.partial-${randomUUID()}`;
  try {
    const db = await openSqliteHandle(partial);
    try {
      db.exec(LOAD_SETTINGS);
      await fill(db, download);
      // Never WAL: such a file doesn't open in a read-only folder, and its side files go by path.
      db.exec('PRAGMA journal_mode = DELETE;');
    } finally {
      db.close();
    }
    await writeThrough(partial);
    const finished = replace ? undefined : await openIndexFile(path, download.identity);
    if (finished) finished.handle.close();
    else await rename(partial, path);
  } finally {
    await Promise.allSettled(
      PARTIAL_ENDINGS.map((ending) => rm(partial + ending, { force: true })),
    );
  }
}

/** Loads a download into memory. The database lives as long as its handle. */
export async function buildInMemory(download: Download): Promise<OpenFile> {
  const db = await openSqliteHandle(':memory:');
  try {
    await fill(db, download);
    return { handle: db, meta: readMeta(db, download.identity) };
  } catch (error) {
    db.close();
    throw error;
  }
}

const fill = (
  db: SqliteHandle,
  { archive, etag, identity, lastModified, loader, ...options }: Download,
) =>
  loadArchive(db, loader, archive, {
    ...options,
    meta: {
      layout: LAYOUT_VERSION,
      ...identity,
      ...(lastModified && { last_modified: lastModified }),
      ...(etag && { etag }),
    },
  });

/** SQLite was told not to wait for the disk, so the file is flushed once, off the event loop. */
async function writeThrough(path: string): Promise<void> {
  const file = await open(path, 'r+');
  try {
    await file.sync();
  } finally {
    await file.close();
  }
}

/**
 * Opens a finished file. Undefined when there is none that can be used; a
 * damaged one, or one that says it is something else, is deleted if possible.
 */
export async function openIndexFile(
  path: string,
  identity: FileIdentity,
): Promise<OpenFile | undefined> {
  try {
    await access(path);
  } catch {
    return;
  }
  let handle: ReadHandle | undefined;
  try {
    handle = await openReadOnly(path);
    return { handle, meta: readMeta(handle, identity) };
  } catch (error) {
    handle?.close();
    if (isUnusable(error)) await rm(path, { force: true }).catch(() => undefined);
    return;
  }
}

/** Damaged, without a `meta` table, or with one that doesn't match. A file that is locked or can't be read may be a good one. */
const isUnusable = (error: unknown): boolean => {
  const code = errorCode(error);
  return code === undefined || code === 'SQLITE_ERROR' || isDamage(error);
};

function readMeta(handle: ReadHandle, { file, release }: FileIdentity): FileMeta {
  const rows = handle.prepare<{ key: string; value: string }>('SELECT key, value FROM meta').all();
  const meta = MetaSchema.parse(Object.fromEntries(rows.map(({ key, value }) => [key, value])));
  if (meta.file !== file || meta.release !== release) {
    throw new Error('The database holds another file or release.');
  }
  return meta;
}
