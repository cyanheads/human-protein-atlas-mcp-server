/**
 * @fileoverview Tests for results kept in memory, and for loads that several
 * callers wait on.
 * @module tests/services/atlas/response-cache.test
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CallBudget } from '@/services/atlas/call-budget.js';
import type { CacheOptions } from '@/services/atlas/response-cache.js';
import type { RequestScope } from '@/services/vocabulary/types.js';
import { settle, settleError } from '../../helpers/clock.js';
import {
  delayed,
  fails,
  hangs,
  importFresh,
  sends,
  useFakeAtlas,
} from '../../helpers/fake-atlas.js';
import { createScope } from '../../helpers/request-scope.js';

const PAGE_URL = 'https://www.proteinatlas.org/about/help/dataaccess';
const PAGE = '<html lang="en"></html>';

const atlas = useFakeAtlas();
let atlasGet: typeof import('@/services/atlas/http-client.js').atlasGet;
let disposeAtlasClient: typeof import('@/services/atlas/http-client.js').disposeAtlasClient;
let cached: typeof import('@/services/atlas/response-cache.js').cached;

beforeEach(async () => {
  ({ cached } = await importFresh(() => import('@/services/atlas/response-cache.js')));
  ({ atlasGet, disposeAtlasClient } = await import('@/services/atlas/http-client.js'));
});

/** Reads the page through the cache. */
const readPage = (scope: RequestScope, options?: CacheOptions): Promise<string> =>
  cached(
    scope,
    'page',
    async (budget) => {
      const { body, bytes } = await atlasGet(PAGE_URL, 'page', budget, scope.ctx);
      return { value: body, bytes };
    },
    options,
  );

/** A scope whose caller leaves after a time, with a reason of their own. */
function createLeavingScope(ms: number) {
  const caller = new AbortController();
  const reason = new Error('The client closed the call.');
  setTimeout(() => caller.abort(reason), ms);
  return { scope: createScope({ callerSignal: caller.signal }), reason };
}

describe('a value that was read', () => {
  it('is served from memory the next time', async () => {
    atlas.on(PAGE_URL, sends(PAGE));
    await expect(settle(readPage(createScope()))).resolves.toBe(PAGE);
    await expect(settle(readPage(createScope()))).resolves.toBe(PAGE);
    expect(atlas.requests).toHaveLength(1);
  });

  it('is served even to a caller with no time left', async () => {
    atlas.on(PAGE_URL, sends(PAGE));
    await settle(readPage(createScope()));
    const scope = createScope({ totalMs: 10 });
    await vi.advanceTimersByTimeAsync(10);
    await expect(settle(readPage(scope))).resolves.toBe(PAGE);
  });

  it('is read again for another release, and both are kept', async () => {
    const older = sends('<html lang="en">26.0</html>');
    const newer = sends('<html lang="en">26.1</html>');
    atlas.on(PAGE_URL, older, newer);
    const next = { version: '26.0', date: '2027-01-14' };
    const read = async (scope: RequestScope) => await settle(readPage(scope));
    expect(await read(createScope())).toContain('26.0');
    expect(await read(createScope({ release: next }))).toContain('26.1');
    expect(await read(createScope())).toContain('26.0');
    expect(await read(createScope({ release: next }))).toContain('26.1');
    expect(atlas.requests).toHaveLength(2);
  });

  it('is not kept when reading it failed', async () => {
    atlas.on(PAGE_URL, fails(400), sends(PAGE));
    await expect(settleError(readPage(createScope()))).resolves.toMatchObject({
      data: { reason: 'upstream_changed' },
    });
    await expect(settle(readPage(createScope()))).resolves.toBe(PAGE);
    expect(atlas.requests).toHaveLength(2);
  });
});

describe('what is dropped first', () => {
  /** Reads a value of a size, and gives whether it had to be loaded. */
  const isLoaded = async (key: string, bytes = 1, options?: CacheOptions): Promise<boolean> => {
    const load = vi.fn(() => Promise.resolve({ value: key, bytes }));
    await expect(settle(cached(createScope(), key, load, options))).resolves.toBe(key);
    return load.mock.calls.length > 0;
  };
  const readMany = async (count: number, options?: CacheOptions) => {
    for (let index = 0; index < count; index += 1) await isLoaded(`value ${index}`, 1, options);
  };

  it('is the oldest of 200 responses', async () => {
    await readMany(200);
    expect(await isLoaded('value 0')).toBe(false);
    // The first was just used, so the second is now the oldest.
    expect(await isLoaded('one more')).toBe(true);
    expect(await isLoaded('value 0')).toBe(false);
    expect(await isLoaded('value 2')).toBe(false);
    expect(await isLoaded('value 1')).toBe(true);
  });

  it('is the oldest of 20 gene records', async () => {
    const records = { store: 'gene_records' } as const;
    await readMany(20, records);
    expect(await isLoaded('value 0', 1, records)).toBe(false);
    expect(await isLoaded('one more', 1, records)).toBe(true);
    expect(await isLoaded('value 0', 1, records)).toBe(false);
    expect(await isLoaded('value 1', 1, records)).toBe(true);
  });

  it('is as many of the oldest as it takes to stay within 80 MB', async () => {
    await isLoaded('a', 20_000_000);
    await isLoaded('b', 20_000_000);
    await isLoaded('c', 40_000_000);
    expect(await isLoaded('a', 20_000_000)).toBe(false);
    // 80 MB are full. 30 MB more take the place of b and c.
    expect(await isLoaded('d', 30_000_000)).toBe(true);
    expect(await isLoaded('a', 20_000_000)).toBe(false);
    expect(await isLoaded('d', 30_000_000)).toBe(false);
    expect(await isLoaded('b', 1)).toBe(true);
    expect(await isLoaded('c', 1)).toBe(true);
  });

  it('is no gene record for its size', async () => {
    const records = { store: 'gene_records' } as const;
    await isLoaded('large', 60_000_000, records);
    await isLoaded('larger', 60_000_000, records);
    expect(await isLoaded('large', 1, records)).toBe(false);
  });
});

describe('two callers who ask for the same thing', () => {
  it('share one request', async () => {
    atlas.on(PAGE_URL, delayed(3000, sends(PAGE)));
    const both = Promise.all([readPage(createScope()), readPage(createScope())]);
    await expect(settle(both)).resolves.toEqual([PAGE, PAGE]);
    expect(atlas.requests).toHaveLength(1);
  });

  it('share its failure', async () => {
    atlas.on(PAGE_URL, delayed(3000, fails(400)));
    const both = Promise.all([
      settleError(readPage(createScope())),
      settleError(readPage(createScope())),
    ]);
    const failure = { data: { reason: 'upstream_changed' } };
    await expect(both).resolves.toMatchObject([failure, failure]);
    expect(atlas.requests).toHaveLength(1);
  });

  it('can leave without stopping it for the other', async () => {
    atlas.on(PAGE_URL, delayed(5000, sends(PAGE)));
    const { scope, reason } = createLeavingScope(1000);
    const left = settleError(readPage(scope));
    const stayed = settle(readPage(createScope()));
    expect(await left).toBe(reason);
    expect(await stayed).toBe(PAGE);
    expect(performance.now()).toBe(5000);
    expect(atlas.requests[0]?.signal.aborted).toBe(false);
    expect(atlas.requests).toHaveLength(1);
  });

  it('can run out of time without stopping it for the other', async () => {
    atlas.on(PAGE_URL, delayed(5000, sends(PAGE)));
    const short = settleError(readPage(createScope({ totalMs: 2000 })));
    const long = settle(readPage(createScope()));
    await expect(short).resolves.toMatchObject({ data: { reason: 'deadline_exceeded' } });
    await expect(long).resolves.toBe(PAGE);
    expect(atlas.requests).toHaveLength(1);
  });
});

describe('a request everyone has left', () => {
  it('is stopped, and sent anew for the next caller', async () => {
    atlas.on(PAGE_URL, hangs, sends(PAGE));
    const first = createLeavingScope(1000);
    const last = createLeavingScope(3000);
    const all = Promise.all([
      settleError(readPage(first.scope)),
      settleError(readPage(last.scope)),
    ]);
    await vi.advanceTimersByTimeAsync(2000);
    expect(atlas.requests[0]?.signal.aborted).toBe(false);
    expect(await all).toEqual([first.reason, last.reason]);
    expect(atlas.requests[0]?.signal.aborted).toBe(true);

    await expect(settle(readPage(createScope()))).resolves.toBe(PAGE);
    expect(atlas.requests).toHaveLength(2);
  });

  it('goes on when it is a lasting one, so that the next call finds the value', async () => {
    atlas.on(PAGE_URL, delayed(9000, sends(PAGE)));
    const lasting = { lasting: true };
    await expect(
      settleError(readPage(createScope({ totalMs: 4000 }), lasting)),
    ).resolves.toMatchObject({ data: { reason: 'deadline_exceeded' } });
    expect(performance.now()).toBe(4000);
    expect(atlas.requests[0]?.signal.aborted).toBe(false);

    await vi.advanceTimersByTimeAsync(5000);
    await expect(settle(readPage(createScope(), lasting))).resolves.toBe(PAGE);
    expect(atlas.requests).toHaveLength(1);
  });

  it('is stopped when another lasting one already goes on without a caller', async () => {
    const signals = new Map<string, AbortSignal>();
    const read = (key: string, totalMs: number) =>
      settleError(
        cached(
          createScope({ totalMs }),
          key,
          ({ signal }) => {
            signals.set(key, signal);
            return new Promise<never>((_resolve, reject) => {
              signal.addEventListener('abort', () => reject(signal.reason), { once: true });
            });
          },
          { lasting: true },
        ),
      );
    const waiting = Promise.all([read('first', 1000), read('second', 2000), read('third', 9000)]);
    await vi.advanceTimersByTimeAsync(3000);
    expect(signals.get('first')?.aborted).toBe(false);
    expect(signals.get('second')?.aborted).toBe(true);
    expect(signals.get('third')?.aborted).toBe(false);
    await waiting;
    expect(signals.get('third')?.aborted).toBe(true);
  });

  it('can be joined again while it is under way', async () => {
    atlas.on(PAGE_URL, delayed(9000, sends(PAGE)));
    const lasting = { lasting: true };
    await settleError(readPage(createScope({ totalMs: 4000 }), lasting));
    await expect(settle(readPage(createScope(), lasting))).resolves.toBe(PAGE);
    expect(performance.now()).toBe(9000);
    expect(atlas.requests).toHaveLength(1);
  });

  it('ends after 120 seconds even when it is a lasting one', async () => {
    const load = vi.fn(
      ({ signal }: { signal: AbortSignal }) =>
        new Promise<never>((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason), { once: true });
        }),
    );
    const read = (totalMs: number) =>
      settleError(cached(createScope({ totalMs }), 'genome', load, { lasting: true }));
    await read(1000);
    await vi.advanceTimersByTimeAsync(118_000);
    await read(500);
    expect(load).toHaveBeenCalledTimes(1);
    expect(load.mock.calls[0]?.[0].signal.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(500);
    expect(load.mock.calls[0]?.[0].signal.aborted).toBe(true);
    await read(1000);
    expect(load).toHaveBeenCalledTimes(2);
  });
});

describe('a caller that joins a request late', () => {
  it('has it sent again when its time ends before the time of the caller', async () => {
    const startedAt: number[] = [];
    const load = ({ signal }: CallBudget) => {
      startedAt.push(performance.now());
      return startedAt.length === 1
        ? new Promise<never>((_resolve, reject) => {
            signal.addEventListener('abort', () => reject(signal.reason), { once: true });
          })
        : Promise.resolve({ value: PAGE, bytes: PAGE.length });
    };
    const first = settleError(cached(createScope(), 'page', load));
    await vi.advanceTimersByTimeAsync(45_000);
    await expect(settle(cached(createScope(), 'page', load))).resolves.toBe(PAGE);
    await expect(first).resolves.toMatchObject({ data: { reason: 'deadline_exceeded' } });
    expect(startedAt).toEqual([0, 50_000]);
  });
});

describe('a caller with no time left', () => {
  it('starts nothing', async () => {
    const reason = new Error('The client closed the call.');
    const scope = createScope({ callerSignal: AbortSignal.abort(reason) });
    const load = vi.fn();
    expect(await settleError(cached(scope, 'page', load))).toBe(reason);
    expect(load).not.toHaveBeenCalled();
  });
});

describe('shutting down', () => {
  it.each([{ lasting: false }, { lasting: true }])(
    'tells everyone who waits, with %o',
    async (options) => {
      atlas.on(PAGE_URL, hangs);
      const waiting = Promise.all([
        settleError(readPage(createScope(), options)),
        settleError(readPage(createScope(), options)),
      ]);
      await vi.advanceTimersByTimeAsync(0);
      disposeAtlasClient();
      const stopped = {
        message: expect.stringContaining('shutting down'),
        data: { reason: 'upstream_unavailable' },
      };
      await expect(waiting).resolves.toMatchObject([stopped, stopped]);
      expect(atlas.requests[0]?.signal.aborted).toBe(true);
    },
  );
});
