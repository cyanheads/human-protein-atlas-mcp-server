/**
 * @fileoverview Tests for using a data file: when it is downloaded, who waits for it,
 * what the status says, and how a failure is tried again. Files, the database, and the
 * network client are real. Only the answers of the atlas and the clock are not.
 * @module tests/services/index/index-store.test
 */

import {
  chmodSync,
  closeSync,
  existsSync,
  openSync,
  renameSync,
  statSync,
  utimesSync,
  writeFileSync,
  writeSync,
} from 'node:fs';
import { join } from 'node:path';
import { McpError } from '@cyanheads/mcp-ts-core/errors';
import { openSqliteHandle } from '@cyanheads/mcp-ts-core/mirror';
import { logger } from '@cyanheads/mcp-ts-core/utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { INDEX_FILES, type IndexFile } from '@/services/index/types.js';
import { until } from '../../helpers/clock.js';
import { manyPairs, pairGene, useTestFolder } from '../../helpers/data-files.js';
import {
  fails,
  hangs,
  importFresh,
  type Reply,
  sends,
  useFakeAtlas,
} from '../../helpers/fake-atlas.js';
import { createScope, TEST_SNAPSHOT } from '../../helpers/request-scope.js';
import { zip } from '../../helpers/zip.js';

type Store = typeof import('@/services/index/index-store.js');

const FILE = 'interaction_consensus';
const DB = `${FILE}.db`;
const address = (file: IndexFile) => `https://www.proteinatlas.org/download/tsv/${file}.tsv.zip`;

const PAIRS = manyPairs();
const ARCHIVE = zip(PAIRS);
const GENE = pairGene(5_000);
const sendsPairs = sends(ARCHIVE, {
  headers: { etag: '"17c"', 'last-modified': 'Tue, 10 Nov 2026 23:37:22 GMT' },
});

const RELEASE = TEST_SNAPSHOT.release;
const LATER = { version: '26.1', date: '2026-12-03' };
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

// Loads take turns with `setImmediate`, and read files, so both stay real.
const atlas = useFakeAtlas(['Date', 'performance', 'setTimeout', 'clearTimeout']);
const folder = useTestFolder();
let store: Store;
const stores: Store[] = [];

/** The store of another process, as far as anything kept in memory goes. */
async function newStore(): Promise<Store> {
  const fresh = await importFresh(() => import('@/services/index/index-store.js'));
  stores.push(fresh);
  return fresh;
}

beforeEach(async () => {
  store = await newStore();
});
afterEach(async () => {
  await Promise.all(stores.splice(0).map(({ closeIndex }) => closeIndex()));
  vi.restoreAllMocks();
});

const statusOf = (file: IndexFile, of = store, release = RELEASE) =>
  of.getIndexStatus(release).files.find((entry) => entry.file === file);

async function errorOf(work: Promise<unknown>): Promise<McpError> {
  const error = await work.then(
    () => undefined,
    (reason: unknown) => reason,
  );
  // The modules are loaded anew for each test, the framework isn't.
  if (!(error instanceof McpError)) throw new Error('Not one of the errors.', { cause: error });
  return error;
}

const reasonOf = async (work: Promise<unknown>) => (await errorOf(work)).data?.reason;

/** A reply that waits until it is let go. */
function held(reply: Reply): { readonly reply: Reply; readonly release: () => void } {
  const { promise, resolve } = Promise.withResolvers<void>();
  return {
    release: resolve,
    async reply(request) {
      await promise;
      return await reply(request);
    },
  };
}

describe('the first use of a file', () => {
  it('downloads it, and the next ones use what was loaded', async () => {
    atlas.on(address(FILE), sendsPairs);
    const reader = await store.useFile(createScope(), FILE);
    expect(reader.partners(GENE)).toHaveLength(4);
    expect(await store.useFile(createScope(), FILE)).toBe(reader);
    expect(atlas.urls).toEqual([address(FILE)]);
    expect(folder.list()).toEqual([DB]);
  });

  it('is of the one file, and leaves the others alone', async () => {
    atlas.on(address(FILE), sendsPairs);
    await store.useFile(createScope(), FILE);
    const states = store.getIndexStatus(RELEASE).files.map(({ file, state }) => [file, state]);
    expect(states).toEqual(
      INDEX_FILES.map((file) => [file, file === FILE ? 'ready' : 'not_loaded']),
    );
  });

  it('is shared by everyone who asks while it loads', async () => {
    const { reply, release } = held(sendsPairs);
    atlas.on(address(FILE), reply);
    const readers = [1, 2, 3].map(() => store.useFile(createScope(), FILE));
    await until(() => atlas.requests.length > 0);
    readers.push(store.useFile(createScope(), FILE));
    release();
    const [first, ...others] = await Promise.all(readers);
    for (const other of others) expect(other).toBe(first);
    expect(atlas.requests).toHaveLength(1);
  });
});

describe('the status', () => {
  it('has every file and its tools before any is used', () => {
    expect(store.getIndexStatus(RELEASE)).toEqual({
      storage: 'disk',
      files: [
        { file: 'rna_tissue_hpa', state: 'not_loaded', usedBy: ['hpa_get_expression'] },
        { file: 'rna_tissue_gtex', state: 'not_loaded', usedBy: ['hpa_get_expression'] },
        { file: 'rna_tissue_fantom', state: 'not_loaded', usedBy: ['hpa_get_expression'] },
        { file: 'cancer_data', state: 'not_loaded', usedBy: ['hpa_get_cancer_evidence'] },
        {
          file: 'cancer_cptac',
          state: 'not_loaded',
          usedBy: ['hpa_get_cancer_evidence', 'hpa_search_genes'],
        },
        { file: 'interaction_consensus', state: 'not_loaded', usedBy: ['hpa_get_gene'] },
        {
          file: 'blood_pea_disease_de',
          state: 'not_loaded',
          usedBy: ['hpa_search_disease_proteins', 'hpa_list_reference'],
        },
        { file: 'rna_cell_lines', state: 'not_loaded', usedBy: ['hpa_find_cell_lines'] },
        {
          file: 'rna_cell_line_tcga_comparison',
          state: 'not_loaded',
          usedBy: ['hpa_find_cell_lines'],
        },
      ],
    });
  });

  it('follows a load from the download to the last byte', async () => {
    const { reply, release } = held(sendsPairs);
    atlas.on(address(FILE), reply);
    const using = store.useFile(createScope(), FILE);
    await until(() => atlas.requests.length > 0);
    expect(statusOf(FILE)).toEqual({ file: FILE, state: 'loading', usedBy: ['hpa_get_gene'] });

    release();
    const seen: number[] = [];
    await until(() => {
      const status = statusOf(FILE);
      if (status?.state === 'loading' && status.bytesDone !== undefined) {
        expect(status.bytesTotal).toBe(Buffer.byteLength(PAIRS));
        seen.push(status.bytesDone);
      }
      return status?.state === 'ready';
    });
    await using;
    expect(seen.length).toBeGreaterThan(2);
    expect(seen).toEqual(seen.toSorted((a, b) => a - b));
    expect(seen[0]).toBeLessThan(Buffer.byteLength(PAIRS));

    expect(statusOf(FILE)).toEqual({
      file: FILE,
      state: 'ready',
      rows: 22_000,
      fileDate: '2026-11-10',
      usedBy: ['hpa_get_gene'],
    });
  });

  it('has no date for a file that came without one', async () => {
    atlas.on(address(FILE), sends(ARCHIVE, { headers: { 'last-modified': 'last week' } }));
    await store.useFile(createScope(), FILE);
    expect(statusOf(FILE)).toEqual({
      file: FILE,
      state: 'ready',
      rows: 22_000,
      usedBy: ['hpa_get_gene'],
    });
  });
});

describe('a caller', () => {
  it('whose time ends first is told to repeat the call, and the load goes on', async () => {
    const { reply, release } = held(sendsPairs);
    atlas.on(address(FILE), reply);
    const using = errorOf(store.useFile(createScope({ totalMs: 20 * SECOND }), FILE));
    await until(() => atlas.requests.length > 0);
    vi.advanceTimersByTime(20 * SECOND);
    const error = await using;
    expect(error.message).toBe(
      'The data file interaction_consensus is still loading. Repeat the call in 10 seconds.',
    );
    expect(error.data).toEqual({ reason: 'data_loading', file: FILE, retryAfter: 10 });

    release();
    await until(() => statusOf(FILE)?.state === 'ready');
    const reader = await store.useFile(createScope(), FILE);
    expect(reader.partners(GENE)).toHaveLength(4);
    expect(atlas.requests).toHaveLength(1);
  });

  it('who leaves gets their own reason, and the others the file', async () => {
    const { reply, release } = held(sendsPairs);
    atlas.on(address(FILE), reply);
    const caller = new AbortController();
    const leaving = store.useFile(createScope({ callerSignal: caller.signal }), FILE);
    const staying = store.useFile(createScope(), FILE);
    await until(() => atlas.requests.length > 0);
    const reason = new Error('Cancelled by the user.');
    caller.abort(reason);
    await expect(leaving).rejects.toBe(reason);
    expect(atlas.requests[0]?.signal.aborted).toBe(false);
    release();
    expect((await staying).partners(GENE)).toHaveLength(4);
  });

  it('who has left before the call starts nothing', async () => {
    const reason = new Error('Cancelled by the user.');
    const callerSignal = AbortSignal.abort(reason);
    await expect(store.useFile(createScope({ callerSignal }), FILE)).rejects.toBe(reason);
    expect(statusOf(FILE)?.state).toBe('not_loaded');
    expect(atlas.requests).toEqual([]);
  });

  it('without time left still gets a file that is ready', async () => {
    atlas.on(address(FILE), sendsPairs);
    await store.useFile(createScope(), FILE);
    const late = createScope({ totalMs: SECOND });
    vi.advanceTimersByTime(2 * SECOND);
    expect((await store.useFile(late, FILE)).partners(GENE)).toHaveLength(4);
  });
});

describe('a load that fails', () => {
  it('is tried again after a wait that doubles from a minute to half an hour', async () => {
    atlas.on(address(FILE), fails(404));
    const waits: unknown[] = [];
    for (let failures = 1; failures <= 8; failures += 1) {
      const { data } = await errorOf(store.useFile(createScope(), FILE));
      expect(data).toMatchObject({ reason: 'data_load_failed', file: FILE });
      expect(atlas.requests).toHaveLength(failures);
      waits.push(data?.retryAfter);

      vi.advanceTimersByTime(Number(data?.retryAfter) * SECOND - 1);
      expect((await errorOf(store.useFile(createScope(), FILE))).data?.retryAfter).toBe(1);
      expect(atlas.requests).toHaveLength(failures);
      vi.advanceTimersByTime(1);
    }
    expect(waits).toEqual([60, 120, 240, 480, 960, 1800, 1800, 1800]);

    atlas.on(address(FILE), sendsPairs);
    expect((await store.useFile(createScope(), FILE)).partners(GENE)).toHaveLength(4);
    expect(statusOf(FILE)).not.toHaveProperty('lastError');
  });

  it('is told in the status and to the caller, without a path or an address', async () => {
    const logged = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
    atlas.on(address(FILE), fails(404));
    const now = Date.now();
    const error = await errorOf(store.useFile(createScope(), FILE));
    const cause = 'The Human Protein Atlas no longer serves this file as it did before.';
    expect(error.message).toBe(
      `The data file interaction_consensus could not be loaded. ${cause} Repeat the call in 60 seconds.`,
    );
    expect(statusOf(FILE)).toEqual({
      file: FILE,
      state: 'failed',
      lastError: cause,
      retryAt: now + MINUTE,
      usedBy: ['hpa_get_gene'],
    });
    expect(folder.list()).toEqual([]);
    expect(logged).toHaveBeenCalledTimes(1);
  });

  it('leaves a refused file alone for six hours', async () => {
    atlas.on(address(FILE), sends(zip(PAIRS.replace('datasets', 'sources'))));
    const { data, message } = await errorOf(store.useFile(createScope(), FILE));
    expect(data).toEqual({ reason: 'data_load_failed', file: FILE, retryAfter: 6 * 3600 });
    expect(message).toContain('The file no longer has the column datasets.');
    expect(folder.list()).toEqual([]);

    atlas.on(address(FILE), sendsPairs);
    vi.advanceTimersByTime(6 * HOUR - 1);
    await expect(reasonOf(store.useFile(createScope(), FILE))).resolves.toBe('data_load_failed');
    expect(atlas.requests).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect((await store.useFile(createScope(), FILE)).partners(GENE)).toHaveLength(4);
  });

  it('is tried again within the minute when the archive arrives cut off', async () => {
    atlas.on(address(FILE), sends(ARCHIVE.slice(0, 5000)));
    const using = errorOf(store.useFile(createScope(), FILE));
    for (const attempts of [1, 2, 3]) {
      await until(() => atlas.requests.length >= attempts);
      await vi.advanceTimersByTimeAsync(3 * SECOND);
    }
    const { data } = await using;
    expect(data).toMatchObject({ reason: 'data_load_failed', retryAfter: expect.any(Number) });
    expect(data?.retryAfter).toBeLessThanOrEqual(60);
    expect(statusOf(FILE)?.lastError).toBe('The Human Protein Atlas did not send the file.');
    expect(atlas.requests).toHaveLength(3);
  });

  it('ends by itself when the atlas never answers', async () => {
    atlas.on(address(FILE), hangs);
    const using = errorOf(store.useFile(createScope(), FILE));
    await until(() => atlas.requests.length > 0);
    await vi.advanceTimersByTimeAsync(50 * SECOND);
    expect((await using).data?.reason).toBe('data_loading');
    expect(statusOf(FILE)?.state).toBe('loading');
    await vi.advanceTimersByTimeAsync(70 * SECOND);
    await until(() => statusOf(FILE)?.state === 'failed');
    expect(statusOf(FILE)?.lastError).toBe('The download did not finish in time.');
  });
});

describe('the files on disk', () => {
  it('are used by the next process, without a request', async () => {
    await folder.place(FILE, PAIRS, { lastModified: 'Tue, 10 Nov 2026 23:37:22 GMT' });
    const reader = await store.useFile(createScope(), FILE);
    expect(reader.partners(GENE)).toHaveLength(4);
    expect(statusOf(FILE)).toMatchObject({ state: 'ready', rows: 22_000, fileDate: '2026-11-10' });
    expect(atlas.requests).toEqual([]);
  });

  it('are marked as in use by a process that only reads them', async () => {
    await folder.place(FILE, PAIRS);
    const longAgo = new Date(Date.now() - 48 * HOUR);
    utimesSync(folder.release, longAgo, longAgo);
    await store.useFile(createScope(), FILE);
    // Another process removes a folder that nothing marked for a day.
    expect(Date.now() - statSync(folder.release).mtimeMs).toBeLessThan(HOUR);
  });

  it('serve two processes that load one at the same time', async () => {
    const other = await newStore();
    const slower = held(sendsPairs);
    atlas.on(address(FILE), sendsPairs, slower.reply);
    const loading = store.useFile(createScope(), FILE);
    await until(() => atlas.requests.length === 1);
    const loadingToo = other.useFile(createScope(), FILE);
    await until(() => atlas.requests.length === 2);

    const first = await loading;
    slower.release();
    const second = await loadingToo;
    // Both go on reading, also from parts of the file they had not read yet.
    for (const index of [1, 5_000, 2_500]) {
      expect(first.partners(pairGene(index))).toHaveLength(4);
      expect(second.partners(pairGene(index))).toHaveLength(4);
    }
    expect(folder.list()).toEqual([DB]);
    expect(atlas.requests).toHaveLength(2);
  });

  it('can be replaced by another process, and are not downloaded again for it', async () => {
    await folder.place(FILE, PAIRS);
    const reader = await store.useFile(createScope(), FILE);
    await folder.place(FILE, PAIRS, { replace: true });
    // Where the system's SQLite gives up a file that was replaced, the next call opens the new one.
    const reads = async () => reader.partners(GENE);
    const outcome = await reads().catch((error: unknown) => (error as McpError).data?.reason);
    expect([expect.any(Array), 'data_loading']).toContainEqual(outcome);
    expect((await store.useFile(createScope(), FILE)).partners(GENE)).toHaveLength(4);
    expect(atlas.requests).toEqual([]);
  });

  it('are opened from the process that was first when they can no longer be written', async () => {
    const warned = vi.spyOn(logger, 'warning').mockImplementation(() => undefined);
    atlas.on(address(FILE), async (request) => {
      await folder.place(FILE, PAIRS);
      chmodSync(folder.release, 0o555);
      return await sendsPairs(request);
    });
    try {
      expect((await store.useFile(createScope(), FILE)).partners(GENE)).toHaveLength(4);
      expect(store.getIndexStatus(RELEASE).storage).toBe('disk');
      expect(warned).not.toHaveBeenCalled();
    } finally {
      chmodSync(folder.release, 0o755);
    }
  });

  it('are kept apart by release', async () => {
    await folder.place(FILE, PAIRS);
    atlas.on(address(FILE), sendsPairs);
    const earlier = await store.useFile(createScope(), FILE);
    // The next release has files of its own, and none of them is open yet.
    expect(statusOf(FILE, store, LATER)).toMatchObject({ state: 'not_loaded' });
    expect(statusOf(FILE)).toMatchObject({ state: 'ready', rows: 22_000 });
    const later = await store.useFile(createScope({ release: LATER }), FILE);
    expect(statusOf(FILE, store, LATER)).toMatchObject({ state: 'ready' });
    expect(atlas.requests).toHaveLength(1);
    expect(folder.list(join(folder.path, 'v1'))).toEqual(['26.0_2026-11-11', '26.1_2026-12-03']);

    // A call that began on the earlier release can finish.
    vi.advanceTimersByTime(99 * SECOND);
    await store.useFile(createScope({ release: LATER }), FILE);
    expect(earlier.partners(GENE)).toHaveLength(4);
    vi.advanceTimersByTime(2 * SECOND);
    await store.useFile(createScope({ release: LATER }), FILE);
    expect(() => earlier.partners(GENE)).toThrow();
    expect(later.partners(GENE)).toHaveLength(4);
  });

  it('of earlier releases are removed once a new one has loaded', async () => {
    const abandoned = join(folder.path, 'v1', '25.1_2026-05-01');
    await folder.place(FILE, PAIRS);
    renameSync(folder.release, abandoned);
    utimesSync(abandoned, new Date(Date.now() - 25 * HOUR), new Date(Date.now() - 25 * HOUR));
    atlas.on(address(FILE), sendsPairs);
    await store.useFile(createScope(), FILE);
    expect(folder.list(join(folder.path, 'v1'))).toEqual(['26.0_2026-11-11']);
  });
});

describe('a folder that cannot be written', () => {
  const warnings = () => vi.spyOn(logger, 'warning').mockImplementation(() => undefined);

  it.each([
    [
      'only for reading',
      () => {
        chmodSync(folder.path, 0o555);
      },
    ],
    [
      'below a file',
      () => {
        writeFileSync(join(folder.path, 'v1'), 'not a folder');
      },
    ],
  ])('because it is %s has the file loaded into memory', async (_what, harm) => {
    const warned = warnings();
    harm();
    atlas.on(address(FILE), sendsPairs);
    try {
      const reader = await store.useFile(createScope(), FILE);
      expect(reader.partners(GENE)).toHaveLength(4);
      expect(reader.partners('ENSG00000999999')).toEqual([]);
      expect(store.getIndexStatus(RELEASE).storage).toBe('memory');
      expect(statusOf(FILE)).toMatchObject({ state: 'ready', rows: 22_000 });

      // The same on the next release: said once is enough.
      vi.advanceTimersByTime(SECOND);
      await store.useFile(createScope({ release: LATER }), FILE);
      expect(warned).toHaveBeenCalledTimes(1);
      expect(warned.mock.calls[0]?.[0]).toContain('HPA_INDEX_DIR');
      expect(existsSync(folder.release)).toBe(false);
    } finally {
      chmodSync(folder.path, 0o755);
    }
  });
});

describe('a damaged file', () => {
  it('is loaded again', async () => {
    writeFileSync(await folder.place(FILE, PAIRS), 'not a database'.repeat(500));
    atlas.on(address(FILE), sendsPairs);
    expect((await store.useFile(createScope(), FILE)).partners(GENE)).toHaveLength(4);
    expect(atlas.requests).toHaveLength(1);
    expect(folder.list()).toEqual([DB]);
  });

  it('is loaded again when the damage shows only while it is read', async () => {
    const warned = vi.spyOn(logger, 'warning').mockImplementation(() => undefined);
    const path = await folder.place(FILE, PAIRS);
    // The first pages, with the description of the file, stay good.
    const goodBytes = 16 * 4096;
    const badBytes = statSync(path).size - goodBytes;
    const file = openSync(path, 'r+');
    writeSync(file, Buffer.alloc(badBytes, 0xab), 0, badBytes, goodBytes);
    closeSync(file);
    const reader = await store.useFile(createScope(), FILE);
    expect(() => reader.partners(GENE)).toThrow(
      'The data file interaction_consensus is still loading. Repeat the call in 10 seconds.',
    );
    expect(warned).toHaveBeenCalledTimes(1);

    atlas.on(address(FILE), sendsPairs);
    expect((await store.useFile(createScope(), FILE)).partners(GENE)).toHaveLength(4);
    expect(atlas.requests).toHaveLength(1);
    // The next process finds a good one.
    const other = await newStore();
    expect((await other.useFile(createScope(), FILE)).partners(GENE)).toHaveLength(4);
    expect(atlas.requests).toHaveLength(1);
  });

  it('without its tables is replaced after a minute', async () => {
    const db = await openSqliteHandle(await folder.place(FILE, PAIRS));
    db.exec('DROP TABLE pair; PRAGMA journal_mode = DELETE;');
    db.close();
    atlas.on(address(FILE), sendsPairs);
    await expect(reasonOf(store.useFile(createScope(), FILE))).resolves.toBe('data_load_failed');
    vi.advanceTimersByTime(MINUTE);
    expect((await store.useFile(createScope(), FILE)).partners(GENE)).toHaveLength(4);
  });
});

describe('closing', () => {
  it('stops a download, and the next use starts again', async () => {
    const logged = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
    atlas.on(address(FILE), hangs);
    const using = reasonOf(store.useFile(createScope(), FILE));
    await until(() => atlas.requests.length > 0);
    const closing = store.closeIndex();
    await expect(reasonOf(store.useFile(createScope(), 'cancer_data'))).resolves.toBe(
      'data_loading',
    );
    await closing;
    await expect(using).resolves.toBe('data_loading');
    expect(atlas.requests[0]?.signal.aborted).toBe(true);
    expect(statusOf(FILE)?.state).toBe('not_loaded');
    expect(folder.list()).toEqual([]);
    expect(logged).not.toHaveBeenCalled();

    vi.advanceTimersByTime(MINUTE);
    atlas.on(address(FILE), sendsPairs);
    expect((await store.useFile(createScope(), FILE)).partners(GENE)).toHaveLength(4);
  });

  it('stops a load halfway, and leaves no partial file', async () => {
    atlas.on(address(FILE), sendsPairs);
    const using = reasonOf(store.useFile(createScope(), FILE));
    await until(() => statusOf(FILE)?.bytesDone !== undefined);
    expect(folder.list()[0]).toMatch(/\.partial-/);
    await store.closeIndex();
    await expect(using).resolves.toBe('data_loading');
    expect(folder.list()).toEqual([]);
  });

  it('closes the files that are open', async () => {
    await folder.place(FILE, PAIRS);
    const reader = await store.useFile(createScope(), FILE);
    await store.closeIndex();
    expect(() => reader.partners(GENE)).toThrow();
    expect(statusOf(FILE)?.state).toBe('not_loaded');
  });
});
