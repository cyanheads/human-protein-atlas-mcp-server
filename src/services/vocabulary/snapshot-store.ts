/**
 * @fileoverview The snapshot files: the one bundled with the package, and the
 * refreshed ones kept beside the data files of their release.
 * @module services/vocabulary/snapshot-store
 */

import { randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { gunzip, gzip } from 'node:zlib';
import { logger, type RequestContext, withExtra } from '@cyanheads/mcp-ts-core/utils';
import { releaseFolder } from '@/services/index/index-folder.js';
import { byNewest, parseReleaseKey, releaseKey, sameRelease } from './release-id.js';
import { decodeSnapshot } from './snapshot.js';
import type { ReleaseId, Snapshot } from './types.js';

/** `src/` and `dist/` lie at the same depth, so this holds from both. */
const BUNDLED_FILE = new URL('../../../assets/snapshot.json.gz', import.meta.url);

const FILE_NAME = 'snapshot.json.gz';

const compress = promisify(gzip);
const expand = promisify(gunzip);

/**
 * The newest snapshot on this machine: a saved one when it is newer than the
 * bundled one and readable, else the bundled one.
 *
 * @throws {Error} when the package lacks a readable snapshot.
 */
export async function openSnapshot(context: RequestContext): Promise<Snapshot> {
  const bundled = await readSnapshot(BUNDLED_FILE, 'bundled');
  for (const release of await listSavedReleases(bundled.release, context)) {
    const saved = await readSaved(release, context);
    // One built before the package was updated has the older package's multiplex or dependent options.
    if (
      saved &&
      byNewest(saved.multiplexRelease, bundled.multiplexRelease) <= 0 &&
      byNewest(saved.dependentOptionsRelease, bundled.dependentOptionsRelease) <= 0
    ) {
      return saved;
    }
  }
  return bundled;
}

const readSnapshot = async (file: string | URL, origin: Snapshot['origin']): Promise<Snapshot> =>
  decodeSnapshot((await expand(await readFile(file))).toString('utf8'), origin);

/** Releases newer than the bundled one that have a folder, newest first. */
async function listSavedReleases(
  bundled: ReleaseId,
  context: RequestContext,
): Promise<ReleaseId[]> {
  try {
    const names = await readdir(dirname(releaseFolder(bundled)));
    return names
      .flatMap((name) => parseReleaseKey(name) ?? [])
      .filter((release) => byNewest(release, bundled) < 0)
      .sort(byNewest);
  } catch (error) {
    ignore('The folder of saved release data could not be read.', error, context);
    return [];
  }
}

async function readSaved(
  release: ReleaseId,
  context: RequestContext,
): Promise<Snapshot | undefined> {
  try {
    const saved = await readSnapshot(join(releaseFolder(release), FILE_NAME), 'cached');
    if (sameRelease(saved.release, release)) return saved;
    throw new Error('The file is of another release than its folder.');
  } catch (error) {
    ignore(
      'A saved snapshot could not be used.',
      error,
      withExtra(context, { release: releaseKey(release) }),
    );
    return;
  }
}

/** The bundled snapshot serves instead. A file that was never written is nothing to report. */
function ignore(what: string, error: unknown, context: RequestContext): void {
  if (codeOf(error) !== 'ENOENT') logger.warning(what, withExtra(context, reasonFor(error)));
}

/**
 * Keeps a refreshed snapshot for the next start. A folder that can't be written
 * costs a new download then, so it is a warning and no failure.
 *
 * @param stored The snapshot's stored form.
 */
export async function saveSnapshot(
  release: ReleaseId,
  stored: string,
  context: RequestContext,
): Promise<void> {
  const file = join(releaseFolder(release), FILE_NAME);
  const partial = `${file}.partial-${randomUUID()}`;
  try {
    await mkdir(dirname(file), { recursive: true });
    await writeFile(partial, await compress(stored));
    await rename(partial, file);
  } catch (error) {
    // It may never have been created, or its folder may be read-only.
    await rm(partial, { force: true }).catch(() => undefined);
    logger.warning(
      'The names of the current release could not be saved, so the next start downloads them again.',
      withExtra(context, reasonFor(error)),
    );
  }
}

const codeOf = (error: unknown): unknown => (error as { code?: unknown } | undefined)?.code;

const reasonFor = (error: unknown) => ({
  cause: error instanceof Error ? error.message : String(error),
});
