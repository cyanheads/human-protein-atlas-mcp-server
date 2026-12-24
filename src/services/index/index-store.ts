/**
 * @fileoverview The seven data files: each downloaded and loaded on first use.
 * One load serves every caller, and outlives the one that started it.
 * @module services/index/index-store
 */

import {
  logger,
  type RequestContext,
  requestContextService,
  runDetached,
  withExtra,
} from '@cyanheads/mcp-ts-core/utils';
import { CALL_BUDGET_MS } from '@/services/atlas/call-budget.js';
import { releaseKey } from '@/services/vocabulary/release-id.js';
import type { ReleaseId, RequestScope } from '@/services/vocabulary/types.js';
import type { FileMeta } from './index-file.js';
import { createReader } from './index-queries.js';
import { describeFailure, loadFailed, stillLoading, waitAfter } from './load-failure.js';
import { type LoadedFile, loadFile } from './load-file.js';
import { errorCode, isReplaced, watchForDamage } from './sqlite.js';
import {
  type FileStatus,
  INDEX_FILES,
  type IndexFile,
  type IndexReader,
  type IndexStatus,
} from './types.js';

/** Longer than a call on an earlier release can still be running. */
const RELEASE_IDLE_MS = 2 * CALL_BUDGET_MS;

const USED_BY: Readonly<Record<IndexFile, readonly string[]>> = {
  rna_tissue_hpa: ['hpa_get_expression'],
  rna_tissue_gtex: ['hpa_get_expression'],
  rna_tissue_fantom: ['hpa_get_expression'],
  cancer_data: ['hpa_get_cancer_evidence'],
  cancer_cptac: ['hpa_get_cancer_evidence'],
  interaction_consensus: ['hpa_get_gene'],
  blood_pea_disease_de: ['hpa_search_disease_proteins', 'hpa_list_reference'],
};

// ── State ───────────────────────────────────────────────────────────────

type FileState =
  | { readonly kind: 'not_loaded' }
  | {
      /** Expanded bytes. Absent while the archive is downloading. */
      bytesDone?: number;
      bytesTotal?: number;
      readonly kind: 'loading';
      /** Settles with the load and never rejects: the outcome is the next state. */
      readonly settled: Promise<void>;
    }
  | {
      readonly close: () => void;
      readonly kind: 'ready';
      readonly meta: FileMeta;
      readonly reader: IndexReader<IndexFile>;
    }
  | { readonly cause: string; readonly kind: 'failed'; readonly retryAt: number };

interface Entry {
  /** The finished file opened but can't be read, so it is replaced instead of opened again. */
  damaged: boolean;
  /** Failed loads in a row. */
  failures: number;
  readonly file: IndexFile;
  readonly release: ReleaseId;
  state: FileState;
}

interface ReleaseFiles {
  readonly entries: Map<IndexFile, Entry>;
  lastUsedAt: number;
}

/** By release key. A second release is here only until calls on the earlier one have finished. */
const releases = new Map<string, ReleaseFiles>();
/** The release seen last, for the status. */
let latest: ReleaseFiles | undefined;
let storage: IndexStatus['storage'] = 'disk';
/** Aborted by `closeIndex`, and replaced once everything is closed. */
let closing = new AbortController();

function entryOf(release: ReleaseId, file: IndexFile): Entry {
  const key = releaseKey(release);
  let files = releases.get(key);
  if (!files) {
    files = { entries: new Map(), lastUsedAt: 0 };
    releases.set(key, files);
    latest = files;
  }
  files.lastUsedAt = Date.now();
  closeIdleReleases();

  let entry = files.entries.get(file);
  if (!entry) {
    entry = { file, release, damaged: false, failures: 0, state: { kind: 'not_loaded' } };
    files.entries.set(file, entry);
  }
  return entry;
}

function closeIdleReleases(): void {
  for (const [key, { entries, lastUsedAt }] of releases) {
    if (Date.now() - lastUsedAt < RELEASE_IDLE_MS) continue;
    const all = [...entries.values()];
    if (all.some(({ state }) => state.kind === 'loading')) continue;
    all.forEach(close);
    releases.delete(key);
  }
}

function close(entry: Entry): void {
  if (entry.state.kind === 'ready') entry.state.close();
  entry.state = { kind: 'not_loaded' };
}

// ── Use ─────────────────────────────────────────────────────────────────

/**
 * Opens a data file for the scope's release, loading it first when needed.
 *
 * @throws {McpError} `data_loading` when the call's time ends first, or `data_load_failed`.
 */
export async function useFile<K extends IndexFile>(
  scope: RequestScope,
  file: K,
): Promise<IndexReader<K>> {
  scope.ctx.signal.throwIfAborted();
  if (closing.signal.aborted) throw stillLoading(file);

  const entry = entryOf(scope.release, file);
  if (isDue(entry.state)) startLoad(entry);
  if (entry.state.kind === 'loading') await waitWithin(scope, entry.state.settled);
  return readerOf(entry) as IndexReader<K>; // Made for the entry's own file.
}

const isDue = (state: FileState): boolean =>
  state.kind === 'not_loaded' || (state.kind === 'failed' && state.retryAt <= Date.now());

function readerOf({ file, state }: Entry): IndexReader<IndexFile> {
  switch (state.kind) {
    case 'ready':
      return state.reader;
    case 'failed':
      throw loadFailed(file, state.cause, state.retryAt);
    case 'loading':
    case 'not_loaded': // Stopped by `closeIndex`.
      throw stillLoading(file);
  }
}

/**
 * Waits for a load, or until the call's time is used, whichever is first. The
 * load goes on either way.
 *
 * @throws the caller's own reason when they left.
 */
async function waitWithin(scope: RequestScope, settled: Promise<void>): Promise<void> {
  const { signal } = scope.budget;
  if (!signal.aborted) {
    const { promise: ended, resolve } = Promise.withResolvers<void>();
    const end = () => resolve();
    signal.addEventListener('abort', end, { once: true });
    await Promise.race([settled, ended]);
    signal.removeEventListener('abort', end);
  }
  scope.ctx.signal.throwIfAborted();
}

// ── Load ────────────────────────────────────────────────────────────────

function startLoad(entry: Entry): void {
  const { file, release } = entry;
  // Not the caller's own context or trace: others wait for the same load.
  const context = requestContextService.createRequestContext({
    operation: 'loadDataFile',
    additionalContext: { file, release: releaseKey(release) },
  });
  const load = () =>
    loadFile({
      context,
      file,
      release,
      replace: entry.damaged,
      stop: closing.signal,
      onProgress(done, total) {
        if (entry.state.kind !== 'loading') return;
        entry.state.bytesDone = done;
        entry.state.bytesTotal = total;
      },
    });
  entry.state = {
    kind: 'loading',
    settled: runDetached(load)
      .then((loaded) => finish(entry, loaded, context))
      .catch((error: unknown) => fail(entry, error, context)),
  };
}

function finish(entry: Entry, loaded: LoadedFile, context: RequestContext): void {
  const { handle, meta } = loaded;
  const watched = watchForDamage(handle, (error) => {
    close(entry);
    if (isReplaced(error)) {
      logger.info('A data file was replaced, and is opened again on its next use.', context);
    } else {
      entry.damaged = true;
      logger.warning(
        'A stored data file is damaged, and is loaded again on its next use.',
        withExtra(context, { code: errorCode(error) }),
      );
    }
    throw stillLoading(entry.file);
  });
  let reader: IndexReader<IndexFile>;
  try {
    reader = createReader(entry.file, watched, meta);
  } catch (error) {
    // Its tables aren't there, so opening it again would end the same way.
    handle.close();
    entry.damaged = true;
    throw error;
  }
  if (loaded.storage) storage = loaded.storage;
  entry.failures = 0;
  entry.damaged = false;
  entry.state = { kind: 'ready', meta, reader, close: () => handle.close() };
}

function fail(entry: Entry, error: unknown, context: RequestContext): void {
  if (closing.signal.aborted) {
    entry.state = { kind: 'not_loaded' };
    return;
  }
  entry.failures++;
  const cause = describeFailure(error);
  const retryAt = Date.now() + waitAfter(error, entry.failures);
  entry.state = { kind: 'failed', cause, retryAt };
  logger.error(
    'A data file could not be loaded.',
    error instanceof Error ? error : new Error(cause, { cause: error }),
    withExtra(context, { failures: entry.failures, retryAt: new Date(retryAt).toISOString() }),
  );
}

// ── Status and shutdown ─────────────────────────────────────────────────

/** The files of the release in use. A file this process hasn't opened yet is `not_loaded`, even when it is on disk. */
export function getIndexStatus(): IndexStatus {
  return {
    storage,
    files: INDEX_FILES.map((file) => ({
      file,
      usedBy: USED_BY[file],
      ...describeState(latest?.entries.get(file)?.state ?? { kind: 'not_loaded' }),
    })),
  };
}

function describeState(state: FileState): Omit<FileStatus, 'file' | 'usedBy'> {
  switch (state.kind) {
    case 'not_loaded':
      return { state: 'not_loaded' };
    case 'loading': {
      const { bytesDone, bytesTotal } = state;
      return {
        state: 'loading',
        ...(bytesDone !== undefined && bytesTotal !== undefined && { bytesDone, bytesTotal }),
      };
    }
    case 'ready': {
      const fileDate = toDate(state.meta.last_modified);
      return { state: 'ready', rows: state.meta.rows, ...(fileDate && { fileDate }) };
    }
    case 'failed':
      return { state: 'failed', lastError: state.cause, retryAt: state.retryAt };
  }
}

/** An HTTP date as YYYY-MM-DD. Undefined when it isn't one. */
function toDate(httpDate: string | undefined): string | undefined {
  const time = Date.parse(httpDate ?? '');
  return Number.isNaN(time) ? undefined : new Date(time).toISOString().slice(0, 10);
}

/** Stops loads, waits until they have removed their partial files, and closes every file. */
export async function closeIndex(): Promise<void> {
  closing.abort(new DOMException('The index is closing.', 'AbortError'));
  const entries = [...releases.values()].flatMap((files) => [...files.entries.values()]);
  await Promise.all(entries.map(({ state }) => state.kind === 'loading' && state.settled));
  entries.forEach(close);
  releases.clear();
  latest = undefined;
  storage = 'disk';
  closing = new AbortController();
}
