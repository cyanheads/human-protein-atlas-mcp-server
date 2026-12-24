/**
 * @fileoverview One data file from start to end: open the finished one, or
 * download it and build it on disk, or in memory when the folder can't take it.
 * @module services/index/load-file
 */

import { dirname, join } from 'node:path';
import { logger, type RequestContext, withExtra } from '@cyanheads/mcp-ts-core/utils';
import { startBudget } from '@/services/atlas/call-budget.js';
import { ATLAS_ORIGIN, atlasGet } from '@/services/atlas/http-client.js';
import { releaseKey } from '@/services/vocabulary/release-id.js';
import type { ReleaseId } from '@/services/vocabulary/types.js';
import { FILE_LOADERS } from './file-loaders.js';
import {
  buildIndexFile,
  buildInMemory,
  type Download,
  type OpenFile,
  openIndexFile,
} from './index-file.js';
import { markInUse, releaseFolder, removeLeftovers } from './index-folder.js';
import { errorCode, isStorageFailure, requireSqlite } from './sqlite.js';
import type { IndexFile, IndexStatus } from './types.js';

const DOWNLOADS = `${ATLAS_ORIGIN}/download/tsv`;

/** A load's own time, whatever is left of the call that started it. */
const LOAD_BUDGET_MS = 120_000;

export interface LoadRequest {
  readonly context: RequestContext;
  readonly file: IndexFile;
  /** Called with expanded bytes, once the archive is downloaded. */
  readonly onProgress: (done: number, total: number) => void;
  readonly release: ReleaseId;
  /** Build the file anew, even when a finished one is there. */
  readonly replace: boolean;
  /** Ends the load. Its partial file is removed first. */
  readonly stop: AbortSignal;
}

export interface LoadedFile extends OpenFile {
  /** Where it was built. Absent for a file that was there already. */
  readonly storage?: IndexStatus['storage'];
}

/**
 * @throws {FileRefused} when the download fails a check. Everything else thrown
 *   can pass: an upstream failure, a full disk, a spent budget.
 */
export async function loadFile(request: LoadRequest): Promise<LoadedFile> {
  const { context, file, release, replace, stop } = request;
  const folder = releaseFolder(release);
  const path = join(folder, `${file}.db`);
  const identity = { file, release: releaseKey(release) };

  await requireSqlite();
  const finished = replace ? undefined : await openIndexFile(path, identity);
  if (finished) {
    await markInUse(folder);
    return finished;
  }

  using budget = startBudget(stop, LOAD_BUDGET_MS);
  const { body, etag, lastModified } = await atlasGet(
    `${DOWNLOADS}/${file}.tsv.zip`,
    'file',
    budget,
    context,
  );
  const download: Download = {
    archive: body,
    etag,
    identity,
    lastModified,
    loader: FILE_LOADERS[file],
    onProgress: request.onProgress,
    signal: budget.signal,
  };

  let failure: unknown;
  try {
    await buildIndexFile(path, download, replace);
  } catch (error) {
    if (!isStorageFailure(error)) throw error;
    failure = error;
  }
  // A file that can't be replaced may be the same one, published meanwhile by a process that holds it open.
  const stored = failure && replace ? undefined : await openIndexFile(path, identity);
  if (!stored) {
    warnAboutFolder(folder, failure, context);
    return { ...(await buildInMemory(download)), storage: 'memory' };
  }
  await tidy(folder, context);
  return { ...stored, storage: 'disk' };
}

/** What earlier releases left behind is no reason for a load to fail. */
async function tidy(folder: string, context: RequestContext): Promise<void> {
  try {
    await removeLeftovers(folder);
  } catch (error) {
    logger.debug(
      'Old data files could not be removed.',
      withExtra(context, { code: errorCode(error) }),
    );
  }
}

let warned = false;

/** Once per process: the next file would say the same. */
function warnAboutFolder(folder: string, error: unknown, context: RequestContext): void {
  if (warned) return;
  warned = true;
  logger.warning(
    'Data files cannot be kept in the index folder, so they stay in memory and are downloaded again after a restart. Set HPA_INDEX_DIR to a folder this server can write to.',
    withExtra(context, { code: errorCode(error), indexDir: dirname(dirname(folder)) }),
  );
}
