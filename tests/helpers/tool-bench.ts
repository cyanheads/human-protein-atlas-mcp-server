/**
 * @fileoverview Runs a tool the way a client does: its schema, its handler inside
 * `withRelease`, its text, and its errors, on the package's own snapshot, with the
 * atlas faked and data files in a temporary folder.
 * @module tests/helpers/tool-bench
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import type { z } from '@cyanheads/mcp-ts-core';
import { createMockContext, runToolContract } from '@cyanheads/mcp-ts-core/testing';
import { afterEach, beforeEach, expect, vi } from 'vitest';
import type { IndexFile } from '@/services/index/types.js';
import type { ReleaseId, Snapshot } from '@/services/vocabulary/types.js';
import { flush, settle, until } from './clock.js';
import { type TestFolder, useTestFolder } from './data-files.js';
import { type FakeAtlas, importFresh, sends, useFakeAtlas } from './fake-atlas.js';
import { SNAPSHOT_JSON } from './fixtures.js';
import {
  DATA_ACCESS_URL,
  dataAccessPage,
  GENE_TABLE_URL,
  geneTable,
  geneTableArchive,
  HOME_URL,
  homePage,
} from './release-pages.js';
import { createScope, TEST_SNAPSHOT } from './request-scope.js';

type AnyTool = Parameters<typeof runToolContract>[0];

/** An answer as a client gets it. */
export interface ToolAnswer<D extends AnyTool> {
  /** `structuredContent`: the output, and what every answer states beside it. */
  readonly data: z.output<D['output']> & { credit: string; notice?: string; release: string };
  /** The text of `content[]`. */
  readonly text: string;
}

/** An error as a client gets it. */
export interface ToolFailure {
  readonly code: number;
  readonly data: Readonly<Record<string, unknown>>;
  readonly message: string;
  readonly reason: unknown;
  readonly recovery: unknown;
  readonly text: string;
}

export interface CallOptions {
  /** The caller's own cancellation. */
  readonly signal?: AbortSignal;
}

export interface ToolBench<D extends AnyTool> {
  /** Answers the home page with the release of the snapshot. Tests add what else they need. */
  readonly atlas: FakeAtlas;
  /** Runs a call on the faked clock. Fails the test when the answer is an error. */
  call(input: z.input<D['input']>, options?: CallOptions): Promise<ToolAnswer<D>>;
  /** Runs a call that must end in an error, which its text has to tell as its data does. */
  fail(input: unknown, options?: CallOptions): Promise<ToolFailure>;
  readonly folder: TestFolder;
  /**
   * Lets the atlas serve another release from now on, and the last check be too old
   * for the next call to rely on.
   */
  publish(release: ReleaseId, changes?: Partial<Pick<Snapshot, 'columns' | 'genes'>>): void;
  /** Puts data files on disk and opens them, so that a call reads them at once. */
  readFiles(...files: readonly (IndexFile | readonly [IndexFile, string])[]): Promise<void>;
  /**
   * Runs a call that has a data file downloaded from this address. Requests leave one a
   * second, and a file's can stand behind the search, so the clock moves by seconds.
   * Between them the call looks on disk, which takes longer on a busy machine: each turn
   * reads the same folder, and so waits behind the call's own reads.
   */
  runWithDownload(input: unknown, url: string): Promise<ToolAnswer<D> | ToolFailure>;
  /** Starts a call without moving the clock. End it with `finish`. */
  start(input: unknown, options?: CallOptions): Promise<ToolAnswer<D> | ToolFailure>;
  readonly tool: D;
}

/** Reading a file needs the real `setImmediate`. */
const FAKED = [
  'setTimeout',
  'clearTimeout',
  'setInterval',
  'clearInterval',
  'Date',
  'performance',
] as const;

/** The release of the snapshot that ships with the package. */
export const RELEASE: ReleaseId = { version: '26.0', date: '2026-11-11' };

/** What `release` says on every answer. */
export const RELEASE_LINE = '26.0, 2026-11-11';

/** How `credit` begins on every answer. */
export const HPA_CREDIT =
  'Human Protein Atlas (v26.proteinatlas.org), CC BY 4.0. Cite Uhlén M et al., Science 2015, doi:10.1126/science.1260419.';

/** Longer than an answer about the release counts. */
const STALE_MS = 11 * 60_000;

/** A later release, whose snapshot an earlier run saved. */
export const SAVED_RELEASE: ReleaseId = { version: '27.0', date: '2027-05-05' };

export interface BenchOptions {
  /** Settings, which the server reads once, before a test's first call. */
  readonly env?: Readonly<Record<string, string>>;
  /**
   * Starts from a saved snapshot of `SAVED_RELEASE` instead of the package's own. It has
   * the names and columns of `SEARCH_ROWS`, so sources those rows cover in part can be
   * asked for: 35 cell lines, 20 single-cell types, 92 staining entries.
   */
  readonly saved?: boolean;
}

/** Writes the snapshot where a server that starts looks for a newer one than its own. */
function saveSnapshot(folder: string): void {
  const saved = join(folder, 'v1', `${SAVED_RELEASE.version}_${SAVED_RELEASE.date}`);
  mkdirSync(saved, { recursive: true });
  const stored = { ...JSON.parse(SNAPSHOT_JSON), release: SAVED_RELEASE };
  writeFileSync(join(saved, 'snapshot.json.gz'), gzipSync(JSON.stringify(stored)));
}

/**
 * Sets up each test of the file, or of one `describe`: every module fresh, the
 * snapshot open, and the release confirmed. Calls are timed from there, and
 * `atlas.requests` starts empty.
 */
export function useTool<D extends AnyTool>(
  load: () => Promise<D>,
  { env = {}, saved = false }: BenchOptions = {},
): ToolBench<D> {
  const release = saved ? SAVED_RELEASE : RELEASE;
  const atlas = useFakeAtlas([...FAKED]);
  const folder = useTestFolder();
  let tool: D | undefined;
  const loaded = () => {
    if (!tool) throw new Error('The tool is loaded before each test.');
    return tool;
  };

  beforeEach(async () => {
    // `useTestFolder` takes them back after the test.
    for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
    if (saved) saveSnapshot(folder.path);
    tool = await importFresh(load);
    atlas.on(HOME_URL, sends(homePage(release)));
    const { withRelease } = await import('@/services/vocabulary/release.js');
    // Reading the snapshot takes real time, which a call's clock would run ahead of.
    await done(withRelease(createMockContext(), async () => undefined));
    await vi.advanceTimersByTimeAsync(1000);
    atlas.requests.length = 0;
  });
  afterEach(async () => {
    const { closeIndex } = await import('@/services/index/index-store.js');
    await closeIndex();
  });

  const start: ToolBench<D>['start'] = async (input, { signal } = {}) => {
    const result = await runToolContract(loaded(), input as never, {
      context: signal ? { signal } : {},
    });
    const text = result.content.map((part) => (part.type === 'text' ? part.text : '')).join('\n\n');
    if (!result.isError) {
      return { data: result.structuredContent as ToolAnswer<D>['data'], text };
    }
    const { error } = result.structuredContent as {
      error: { code: number; data?: Record<string, unknown>; message: string };
    };
    const { data = {} } = error;
    return {
      code: error.code,
      data,
      message: error.message,
      reason: data.reason,
      recovery: (data.recovery as { hint?: unknown } | undefined)?.hint,
      text,
    };
  };

  return {
    atlas,
    folder,
    start,
    get tool() {
      return loaded();
    },
    async call(input, options) {
      const result = await settle(start(input, options));
      if ('code' in result) throw new Error(`The call failed: ${result.text}`);
      return result;
    },
    async fail(input, options) {
      const result = await settle(start(input, options));
      if ('code' in result) {
        const text = withoutMarks(result.text);
        expect(text).toContain(withoutMarks(result.message));
        if (typeof result.recovery === 'string') {
          expect(text).toContain(withoutMarks(result.recovery));
        }
        return result;
      }
      throw new Error(`The call was expected to fail: ${result.text}`);
    },
    publish(release, { columns, genes } = {}) {
      atlas
        .on(HOME_URL, sends(homePage(release)))
        .on(DATA_ACCESS_URL, sends(dataAccessPage(columns ?? TEST_SNAPSHOT.columns)))
        .on(GENE_TABLE_URL, sends(geneTableArchive(geneTable(genes?.values()))));
      vi.advanceTimersByTime(STALE_MS);
    },
    async readFiles(...files) {
      const { useFile } = await import('@/services/index/index-store.js');
      for (const entry of files) {
        const [file, tsv] = typeof entry === 'string' ? [entry] : entry;
        await folder.place(file, tsv);
        await done(useFile(createScope(), file));
      }
    },
    async runWithDownload(input, url) {
      const call = start(input);
      for (let second = 0; !atlas.urls.includes(url); second += 1) {
        if (second === 40) throw new Error(`Nothing asked for ${url}.`);
        for (let turn = 0; turn < 50; turn += 1) {
          await readdir(folder.path);
          await flush();
        }
        await vi.advanceTimersByTimeAsync(1000);
      }
      return await settle(call);
    },
  };
}

/** Text without what Markdown adds to it: code marks around names, and escapes. */
const withoutMarks = (text: string): string =>
  text.replace(/\\(?=[^\w\s])/g, '').replaceAll('`', '');

/** The answer of a call that was started, or an error when it failed. */
export function answered<D extends AnyTool>(result: ToolAnswer<D> | ToolFailure): ToolAnswer<D> {
  if ('code' in result) throw new Error(`The call failed: ${result.text}`);
  return result;
}

/** Waits for work that reads files while the clock stands still. */
async function done<T>(work: Promise<T>): Promise<T> {
  let isDone = false;
  const finish = () => {
    isDone = true;
  };
  work.then(finish, finish);
  await until(() => isDone);
  return await work;
}

/** Moves the clock from timer to timer until something is so. */
export async function advanceUntil(isSo: () => boolean): Promise<void> {
  for (await flush(); !isSo(); await flush()) {
    if (vi.getTimerCount() === 0) throw new Error('What was waited for never came.');
    await vi.advanceTimersToNextTimerAsync();
  }
}

/**
 * Ends a call during which the atlas moved to another release: waits, with the clock
 * standing still, for the names of the new release to be read.
 */
export async function finishOnNewRelease<T>(
  atlas: FakeAtlas,
  version: string,
  call: Promise<T>,
): Promise<T> {
  await advanceUntil(() => atlas.urls.includes(GENE_TABLE_URL));
  const { getReleaseStatus } = await import('@/services/vocabulary/release.js');
  await until(() => getReleaseStatus().release.version === version);
  return await settle(call);
}
