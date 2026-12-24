/**
 * @fileoverview Tests for the release a call runs on: when HPA is asked, what a new
 * release does to calls under way, and what the caller is told.
 * @module tests/services/vocabulary/release.test
 */

import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createMockContext, getEnrichment } from '@cyanheads/mcp-ts-core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { finishAnswer } from '@/mcp-server/shared/enrichment.js';
import type { RequestScope } from '@/services/vocabulary/types.js';
import { flush, until } from '../../helpers/clock.js';
import { useTestFolder } from '../../helpers/data-files.js';
import {
  delayed,
  drops,
  fails,
  hangs,
  importFresh,
  type Reply,
  sends,
  useFakeAtlas,
} from '../../helpers/fake-atlas.js';
import {
  DATA_ACCESS_URL,
  dataAccessPage,
  GENE_TABLE_URL,
  geneTable,
  geneTableArchive,
  HOME_URL,
  homePage,
} from '../../helpers/release-pages.js';

const MINUTE_MS = 60_000;

/** The release of the snapshot in the package, and two that come after it. */
const BUNDLED = { version: '26.0', date: '2026-11-11' };
const NEXT = { version: '26.1', date: '2027-05-01' };
const LATER = { version: '27.0', date: '2027-11-01' };

const HOME = 'home';
const BUILD = ['data access', 'gene table'];

const atlas = useFakeAtlas();
const folder = useTestFolder();
let release: typeof import('@/services/vocabulary/release.js');
/** Set once the gene table was sent: what follows is work and no waiting. */
let isTableSent = false;

beforeEach(async () => {
  release = await importFresh(() => import('@/services/vocabulary/release.js'));
  atlas.on(DATA_ACCESS_URL, sends(dataAccessPage()));
  serveTable(sends(geneTableArchive()));
  serve(BUNDLED);
});

// Registered last, so it runs before the folder is removed.
afterEach(async () => {
  await release.closeRelease();
});

const serve = (served: typeof BUNDLED) => atlas.on(HOME_URL, sends(homePage(served)));

const serveTable = (reply: Reply) => {
  isTableSent = false;
  atlas.on(GENE_TABLE_URL, async (request) => {
    const response = await reply(request);
    isTableSent = response.ok;
    return response;
  });
};

const pass = (minutes: number) => vi.advanceTimersByTimeAsync(minutes * MINUTE_MS);

const isOpen = () => {
  try {
    return release.getReleaseStatus() !== undefined;
  } catch {
    return false;
  }
};

/** Ends the process's work, as far as this module goes. The next call opens a snapshot again. */
const shutDown = async () => {
  await release.closeRelease();
  isTableSent = false;
};

/**
 * Brings calls to their end. The clock moves from timer to timer, but stands still
 * while a snapshot is read from its file or built from a table that was sent.
 */
async function finish<T>(work: Promise<T>): Promise<T> {
  let isDone = false;
  const end = () => {
    isDone = true;
  };
  work.then(end, end);
  await until(() => isDone || isOpen());
  for (await flush(); !isDone; await flush()) {
    if (isTableSent) await until(() => isDone);
    else await vi.advanceTimersToNextTimerAsync();
  }
  return await work;
}

/** What one call came to. */
interface Outcome {
  readonly answer?: unknown;
  /** What the call wrote beside its answer, and the notice within it. */
  readonly enrichment: Record<string, unknown>;
  readonly error?: unknown;
  readonly notice: unknown;
  /** The release of each run. */
  readonly runs: readonly string[];
  /** Writes registered with `atEnd` that were carried out. */
  readonly written: readonly string[];
}

type Body = (scope: RequestScope, run: number) => Promise<unknown>;

/** A tool call: it leaves a note, registers a picture, does its work, and ends its answer. */
async function start(body: Body = async () => 'answer', signal?: AbortSignal): Promise<Outcome> {
  const ctx = createMockContext(signal && { signal });
  const runs: string[] = [];
  const written: string[] = [];
  const settled = await release
    .withRelease(ctx, async (scope) => {
      const run = runs.push(scope.release.version);
      scope.notices.push(`Note of run ${run}.`);
      scope.atEnd(() => written.push(`picture of run ${run}`));
      const answer = await body(scope, run);
      finishAnswer(scope, []);
      return answer;
    })
    .then(
      (answer) => ({ answer }),
      (error: unknown) => ({ error }),
    );
  const enrichment = getEnrichment(ctx);
  return { ...settled, enrichment, notice: enrichment.notice, runs, written };
}

const call = (body?: Body, signal?: AbortSignal) => finish(start(body, signal));

/** The requests sent since this was last asked, by what they were for. */
const requested = (): string[] => {
  const names = new Map([
    [HOME_URL, HOME],
    [DATA_ACCESS_URL, 'data access'],
    [GENE_TABLE_URL, 'gene table'],
  ]);
  return atlas.requests.splice(0).map(({ url }) => names.get(url) ?? url);
};

const MOVED =
  'The Human Protein Atlas moved to release 26.1 during this call, so everything here was read again from it.';
const UNANSWERED = 'The Human Protein Atlas did not say which release it serves now.';

describe('a server that never asked', () => {
  it('asks before the first call starts, and not again for the next', async () => {
    const body = vi.fn(async () => requested());
    const first = await call(body);
    expect(first).toMatchObject({
      answer: [HOME],
      runs: ['26.0'],
      notice: 'Note of run 1.',
      written: ['picture of run 1'],
      enrichment: { release: '26.0, 2026-11-11' },
    });
    expect(await call()).toMatchObject({ notice: 'Note of run 1.' });
    expect(requested()).toEqual([]);
    expect(release.getReleaseStatus()).toMatchObject({ release: BUNDLED, origin: 'bundled' });
  });

  it('starts the first call on the newer release that HPA serves', async () => {
    serve(NEXT);
    expect(await call()).toMatchObject({
      answer: 'answer',
      runs: ['26.1'],
      notice: 'Note of run 1.',
      enrichment: { release: '26.1, 2027-05-01' },
    });
    expect(requested()).toEqual([HOME, ...BUILD]);
    expect(release.getReleaseStatus()).toMatchObject({ release: NEXT, origin: 'refreshed' });
  });

  it('goes on with the bundled release when HPA is down, and says so', async () => {
    atlas.on(HOME_URL, drops);
    const { notice, runs } = await call();
    expect(runs).toEqual(['26.0']);
    expect(notice).toBe(
      `Note of run 1. ${UNANSWERED} This answer uses release 26.0, not confirmed since this server started.`,
    );
    // The first try and two more.
    expect(requested()).toEqual([HOME, HOME, HOME]);
    expect(release.getReleaseStatus().checkedAt).toBeUndefined();
  });

  it('waits at most 10 seconds for the release', async () => {
    atlas.on(HOME_URL, hangs);
    const startedAt = Date.now();
    const { notice } = await call();
    expect(notice).toContain(UNANSWERED);
    expect(Date.now() - startedAt).toBe(10_000);
  });
});

describe('an answer from HPA', () => {
  it('counts for 10 minutes', async () => {
    await call();
    requested();
    await pass(9.9);
    await call();
    expect(requested()).toEqual([]);
    await pass(0.2);
    await call();
    expect(requested()).toEqual([HOME]);
    await call();
    expect(requested()).toEqual([]);
  });

  it('is waited for beside the work of the call, not before it', async () => {
    await call();
    await pass(11);
    atlas.on(HOME_URL, delayed(3000, sends(homePage(BUNDLED))));
    const startedAt = Date.now();
    let workedAt: number | undefined;
    const outcome = await call(async () => {
      workedAt = Date.now();
      return 'answer';
    });
    expect(workedAt).toBe(startedAt);
    expect(Date.now() - startedAt).toBe(3000);
    expect(outcome).toMatchObject({ answer: 'answer', notice: 'Note of run 1.' });
  });

  it('that names a newer release has the call run once more on it', async () => {
    await call();
    await pass(11);
    requested();
    serve(NEXT);
    const outcome = await call(async (scope, run) => [run, scope.snapshot.origin]);
    expect(outcome).toEqual({
      answer: [2, 'refreshed'],
      runs: ['26.0', '26.1'],
      // Nothing of the first run is left.
      written: ['picture of run 2'],
      notice: `${MOVED} Note of run 2.`,
      enrichment: {
        release: '26.1, 2027-05-01',
        credit: expect.stringContaining('v26.proteinatlas.org'),
        notice: `${MOVED} Note of run 2.`,
      },
    });
    expect(requested()).toEqual([HOME, ...BUILD]);
    expect(await call()).toMatchObject({ runs: ['26.1'], notice: 'Note of run 1.' });
    expect(requested()).toEqual([]);
  });

  it('that names an earlier release is followed too', async () => {
    serve({ version: '25.1', date: '2026-05-01' });
    expect(await call()).toMatchObject({ runs: ['25.1'] });
  });

  it('that names the same version with another date is a new release', async () => {
    serve({ ...BUNDLED, date: '2026-12-01' });
    expect(await call()).toMatchObject({
      runs: ['26.0'],
      enrichment: { release: '26.0, 2026-12-01' },
    });
    expect(requested()).toEqual([HOME, ...BUILD]);
  });

  it('replaces the failure of a first run by the answer of the second', async () => {
    await call();
    await pass(11);
    serve(NEXT);
    const outcome = await call(async (_, run) => {
      if (run === 1) throw new Error('No such name.');
      return 'found';
    });
    expect(outcome).toMatchObject({ answer: 'found', runs: ['26.0', '26.1'] });
    expect(outcome.error).toBeUndefined();
  });

  it('leaves a failure as it is when the release is the same', async () => {
    const error = new Error('No such name.');
    const outcome = await call(() => Promise.reject(error));
    expect(outcome.error).toBe(error);
    expect(outcome).toMatchObject({ runs: ['26.0'], written: [], enrichment: {} });
  });

  it('leaves nothing of either run when the second one fails', async () => {
    await call();
    await pass(11);
    serve(NEXT);
    const error = new Error('No such name.');
    const outcome = await call((_, run) =>
      run === 1 ? Promise.resolve('answer') : Promise.reject(error),
    );
    expect(outcome.error).toBe(error);
    expect(outcome).toMatchObject({ runs: ['26.0', '26.1'], written: [], enrichment: {} });
  });
});

describe('a check that fails', () => {
  it('is not repeated for a minute, and tells when the release was last confirmed', async () => {
    await call();
    const confirmedAt = new Date().toISOString().slice(0, 16).replace('T', ' ');
    await pass(11);
    requested();
    atlas.on(HOME_URL, drops);
    const DOUBT = `${UNANSWERED} This answer uses release 26.0, last confirmed ${confirmedAt} UTC.`;
    expect((await call()).notice).toBe(`Note of run 1. ${DOUBT}`);
    expect(requested()).toEqual([HOME, HOME, HOME]);

    await pass(0.9);
    expect((await call()).notice).toBe(`Note of run 1. ${DOUBT}`);
    expect(requested()).toEqual([]);

    await pass(0.2);
    serve(BUNDLED);
    expect((await call()).notice).toBe('Note of run 1.');
    expect(requested()).toEqual([HOME]);
  });

  it('can be a page that no longer states its release', async () => {
    atlas.on(HOME_URL, sends(homePage(NEXT).replace('"dateModified"', '"modified"')));
    const { notice, runs } = await call();
    expect(runs).toEqual(['26.0']);
    expect(notice).toContain(UNANSWERED);
    expect(requested()).toEqual([HOME]);
  });
});

describe('a new release that cannot be read', () => {
  const UNREAD =
    'The Human Protein Atlas now serves release 26.1, whose names this server could not read yet. This answer uses release 26.0, last confirmed 202';

  it.each([
    ['a table with a damaged archive', () => serveTable(sends(damagedArchive()))],
    ['a table without a column', () => serveTable(sends(renamedColumnArchive()))],
    ['a page without its column list', () => atlas.on(DATA_ACCESS_URL, sends('<html></html>'))],
    ['a refused download', () => serveTable(fails(403))],
  ])('keeps the old one in use and is tried again after 5 minutes: %s', async (_, breakIt) => {
    await call();
    await pass(11);
    requested();
    serve(NEXT);
    breakIt();
    const { notice, runs } = await call();
    expect(runs).toEqual(['26.0']);
    expect(notice).toContain(UNREAD);
    expect(notice).toMatch(/Names that changed can be missing\. Repeat the call in 5 minutes\.$/);
    expect(requested()[0]).toBe(HOME);
    expect(folder.list(`${folder.path}/v1`)).toEqual([]);

    await pass(4);
    expect((await call()).notice).toMatch(/Repeat the call in a minute\.$/);
    expect(requested()).toEqual([]);

    await pass(1.1);
    atlas.on(DATA_ACCESS_URL, sends(dataAccessPage()));
    serveTable(sends(geneTableArchive()));
    expect(await call()).toMatchObject({
      runs: ['26.0', '26.1'],
      notice: `${MOVED} Note of run 2.`,
    });
    expect(requested()).toEqual([HOME, ...BUILD]);
  });
});

describe('a call that suspects a newer release', () => {
  const suspect: Body = async (scope) => {
    await scope.confirmRelease();
    return `read on ${scope.release.version}`;
  };

  it('has HPA asked at once, and only once', async () => {
    await call();
    await pass(3);
    requested();
    const outcome = await call(async (scope, run) => {
      await scope.confirmRelease();
      return await suspect(scope, run);
    });
    expect(outcome).toMatchObject({ answer: 'read on 26.0', runs: ['26.0'] });
    expect(requested()).toEqual([HOME]);
  });

  it('is run again when HPA has moved', async () => {
    await call();
    await pass(3);
    requested();
    serve(NEXT);
    expect(await call(suspect)).toMatchObject({
      answer: 'read on 26.1',
      runs: ['26.0', '26.1'],
      written: ['picture of run 2'],
      notice: `${MOVED} Note of run 2.`,
    });
    // The second run doesn't ask again.
    expect(requested()).toEqual([HOME, ...BUILD]);
  });

  it('joins the check its call has started', async () => {
    await call();
    await pass(11);
    requested();
    expect(await call(suspect)).toMatchObject({ answer: 'read on 26.0' });
    expect(requested()).toEqual([HOME]);
  });

  it('goes on when HPA cannot be asked, and leaves it alone after a failure', async () => {
    await call();
    await pass(3);
    requested();
    atlas.on(HOME_URL, drops);
    const { answer, notice } = await call(suspect);
    expect(answer).toBe('read on 26.0');
    expect(notice).toContain(UNANSWERED);
    expect(requested()).toEqual([HOME, HOME, HOME]);
    expect(await call(suspect)).toMatchObject({ answer: 'read on 26.0' });
    expect(requested()).toEqual([]);
  });
});

describe('several callers', () => {
  it('share one check and one build', async () => {
    serve(NEXT);
    const outcomes = await finish(Promise.all([start(), start(), start()]));
    expect(outcomes.map(({ runs }) => runs)).toEqual([['26.1'], ['26.1'], ['26.1']]);
    expect(requested()).toEqual([HOME, ...BUILD]);
  });

  it('that arrive during a build wait for it', async () => {
    await call();
    await pass(11);
    requested();
    serve(NEXT);
    serveTable(delayed(5000, sends(geneTableArchive())));
    const early = start();
    // The check and the first page of the build are done, the table is on its way.
    await vi.advanceTimersByTimeAsync(3000);
    expect(requested()).toEqual([HOME, ...BUILD]);
    const late = start();
    const outcomes = await finish(Promise.all([early, late]));
    expect(outcomes.map(({ runs }) => runs)).toEqual([['26.0', '26.1'], ['26.1']]);
    expect(outcomes.map(({ notice }) => notice)).toEqual([
      `${MOVED} Note of run 2.`,
      'Note of run 1.',
    ]);
    expect(requested()).toEqual([]);
  });

  it('get the release although the one who asked for it has left', async () => {
    await call();
    await pass(11);
    requested();
    serve(NEXT);
    serveTable(delayed(5000, sends(geneTableArchive())));
    const caller = new AbortController();
    const reason = new Error('The client closed the call.');
    const leaving = start(undefined, caller.signal);
    await vi.advanceTimersByTimeAsync(1500);
    caller.abort(reason);
    const left = await leaving;
    expect(left.error).toBe(reason);
    expect(left).toMatchObject({ written: [], enrichment: {} });

    expect(await call()).toMatchObject({ runs: ['26.1'], notice: 'Note of run 1.' });
    expect(requested()).toEqual([HOME, ...BUILD]);
  });

  it('are not joined by one who had left before', async () => {
    await call();
    requested();
    const reason = new Error('Gone.');
    const outcome = await call(undefined, AbortSignal.abort(reason));
    expect(outcome.error).toBe(reason);
    expect(outcome.runs).toEqual([]);
    expect(requested()).toEqual([]);
  });
});

describe('a build that takes longer than a call', () => {
  it('lets an answer that is ready go out at the end of its time', async () => {
    await call();
    await pass(11);
    serve(NEXT);
    serveTable(hangs);
    const startedAt = Date.now();
    const early = start();
    await vi.advanceTimersByTimeAsync(4000);
    const late = start();
    const [first, second] = await finish(Promise.all([early, late]));
    expect(first).toMatchObject({ answer: 'answer', runs: ['26.0'] });
    expect(first.notice).toMatch(
      /now serves release 26\.1, whose names this server could not read yet\./,
    );
    // The other one waited for the build before it began.
    expect(second.runs).toEqual([]);
    expect(second.error).toMatchObject({ data: { reason: 'deadline_exceeded' } });
    expect(Date.now() - startedAt).toBe(54_000);
  });
});

describe('closing', () => {
  it('stops a build under way, and leaves no timer', async () => {
    await call();
    await pass(11);
    serve(NEXT);
    serveTable(hangs);
    const waiting = start();
    await vi.advanceTimersByTimeAsync(4000);
    const table = atlas.requests.at(-1);
    expect(table?.url).toBe(GENE_TABLE_URL);
    expect(table?.signal.aborted).toBe(false);

    await release.closeRelease();
    expect(table?.signal.aborted).toBe(true);
    expect(await waiting).toMatchObject({ answer: 'answer', runs: ['26.0'] });
    await flush();
    expect(vi.getTimerCount()).toBe(0);
    expect(() => release.getReleaseStatus()).toThrow('No snapshot is open.');
  });

  it('is harmless before any call, and twice', async () => {
    await release.closeRelease();
    await release.closeRelease();
    expect(() => release.getReleaseStatus()).toThrow('No snapshot is open.');
  });

  it('waits until a new snapshot is saved, which the next start reads', async () => {
    serve(NEXT);
    await call();
    await shutDown();
    expect(folder.list(`${folder.path}/v1/26.1_2027-05-01`)).toEqual(['snapshot.json.gz']);

    requested();
    expect(await call()).toMatchObject({ runs: ['26.1'] });
    expect(release.getReleaseStatus()).toMatchObject({ release: NEXT, origin: 'cached' });
    expect(requested()).toEqual([HOME]);
  });
});

describe('a folder that cannot be written', () => {
  it('costs the saved copy and nothing else', async () => {
    serve(NEXT);
    // Permissions wouldn't stop a test that runs as root.
    writeFileSync(join(folder.path, 'v1'), 'a file where the folder belongs');
    expect(await call()).toMatchObject({ runs: ['26.1'], notice: 'Note of run 1.' });
    await shutDown();
    expect(folder.list(folder.path)).toEqual(['v1']);
    // The next start has to read the names again.
    requested();
    expect(await call()).toMatchObject({ runs: ['26.1'] });
    expect(requested()).toEqual([HOME, ...BUILD]);
  });
});

describe('a second new release', () => {
  it('is built from the one before', async () => {
    serve(NEXT);
    await call();
    await pass(11);
    serve(LATER);
    serveTable(sends(geneTableArchive()));
    expect(await call()).toMatchObject({ runs: ['26.1', '27.0'] });
    // The multiplex names and bundled dependent options still come from the package.
    expect(
      await call(async ({ snapshot }) => ({
        multiplexRelease: snapshot.multiplexRelease,
        dependentOptionsRelease: snapshot.dependentOptionsRelease,
        enzymesSubclasses: snapshot.fields
          .get('protein_class')
          ?.slots[1]?.dependent?.byParent.get('Enzymes'),
      })),
    ).toMatchObject({
      answer: {
        multiplexRelease: BUNDLED,
        dependentOptionsRelease: BUNDLED,
        enzymesSubclasses: expect.arrayContaining(['Oxidoreductases']),
      },
    });
  });
});

/** The archive with some of its packed bytes overwritten. */
function damagedArchive(): Uint8Array<ArrayBuffer> {
  const archive = geneTableArchive();
  archive.fill(0xff, 200, 260);
  return archive;
}

/** The archive of a table whose accession column has another name. */
const renamedColumnArchive = () =>
  geneTableArchive(geneTable().replace('\tUniprot\t', '\tUniProtKB\t'));
