/**
 * @fileoverview The Human Protein Atlas as the network shows it: `fetch` answered by
 * stubs for exact addresses and by a table of search rows, with a log of what was
 * asked. A request nothing answers is rejected, and fails the test.
 * @module tests/helpers/fake-atlas
 */

import { createFetchMock } from '@cyanheads/mcp-ts-core/testing';
import { afterEach, beforeEach, expect, vi } from 'vitest';
import type { SearchJsonRow } from '@/services/atlas/types.js';
import { NOT_FOUND_PAGE } from './fixtures.js';

/** Without its query. */
export const SEARCH_URL = 'https://www.proteinatlas.org/api/search_download.php';

/** One request as it was sent. */
export interface AtlasRequest {
  /** Milliseconds on the faked clock since the test began. */
  readonly atMs: number;
  readonly method: string;
  /** Aborts when the client gives the request up. */
  readonly signal: AbortSignal;
  readonly url: string;
}

/** How a stub answers. One that throws is a connection that failed. */
export type Reply = (request: AtlasRequest) => Response | Promise<Response>;

/** The rows a search finds, and what HPA leaves out of them. */
export interface SearchTable {
  /** Headers behind each specifier, as in a snapshot. */
  readonly columns: ReadonlyMap<string, readonly string[]>;
  /**
   * Ensembl IDs by search text, for searches that name no genes. The text is as HPA
   * takes it, not percent-encoded. An empty one is the search for every gene.
   */
  readonly matches?: Readonly<Record<string, readonly string[]>>;
  readonly rows: readonly SearchJsonRow[];
  /** Genes HPA no longer holds. */
  readonly withoutGenes?: readonly string[];
  /** Trimmed headers HPA no longer sends. */
  readonly withoutHeaders?: readonly string[];
}

export class FakeAtlas {
  /** Every request a stub answered, in order. */
  readonly requests: AtlasRequest[] = [];
  readonly #http = createFetchMock();
  readonly #replies = new Map<string, Reply[]>();
  #startedAt = 0;

  /**
   * Answers one address, given with or without its query. Several replies are used
   * in turn, and the last one stays.
   */
  on(url: string, ...replies: readonly [Reply, ...Reply[]]): this {
    this.#replies.set(withoutScheme(url), [...replies]);
    return this;
  }

  /** Answers searches from a table, by the columns and the Ensembl IDs asked for. */
  answerSearches(table: SearchTable): this {
    return this.on(SEARCH_URL, finds(table));
  }

  /** When each request was sent, in milliseconds since the test began. */
  get times(): number[] {
    return this.requests.map(({ atMs }) => atMs);
  }

  get urls(): string[] {
    return this.requests.map(({ url }) => url);
  }

  /** Requests nothing answered. */
  get unanswered(): string[] {
    return this.#http.calls.flatMap(({ request, route }) =>
      route ? [] : [`${request.method} ${request.url}`],
    );
  }

  install(): void {
    this.#startedAt = Date.now();
    this.requests.length = 0;
    this.#replies.clear();
    this.#http.reset();
    this.#http.route({
      match: (request) => this.#repliesTo(request.url) !== undefined,
      respond: (request) => this.#answer(request),
    });
    this.#http.install();
  }

  restore(): void {
    this.#http.restore();
  }

  #repliesTo(url: string): Reply[] | undefined {
    const exact = withoutScheme(url);
    return this.#replies.get(exact) ?? this.#replies.get(exact.replace(/\?.*$/s, ''));
  }

  async #answer({ method, signal, url }: Request): Promise<Response> {
    const request = { method, signal, url, atMs: Date.now() - this.#startedAt };
    this.requests.push(request);
    const replies = this.#repliesTo(url) ?? [];
    const reply = replies.length > 1 ? replies.shift() : replies[0];
    if (!reply) throw new Error(`Nothing answers ${url}`);

    // Like the real one, it settles when the request is given up, whatever the reply does.
    const { promise: givenUp, reject } = Promise.withResolvers<never>();
    const giveUp = () => reject(signal.reason);
    signal.addEventListener('abort', giveUp, { once: true });
    try {
      const response = await Promise.race([Promise.resolve(request).then(reply), givenUp]);
      if (!response.url) Object.defineProperty(response, 'url', { value: url, configurable: true });
      return response;
    } finally {
      signal.removeEventListener('abort', giveUp);
    }
  }
}

const withoutScheme = (url: string): string => {
  const { host, pathname, search } = new URL(url);
  return `${host}${pathname}${search}`;
};

type FakeTimers = NonNullable<NonNullable<Parameters<typeof vi.useFakeTimers>[0]>['toFake']>;

/** Later than the test before, so that nothing kept in a module still has to wait. */
let clock = Date.parse('2026-12-01T00:00:00Z');

/**
 * Fakes the clock and `fetch` around each test of the file, and fails a test that
 * sent a request nothing answers. Work is run with `settle` from `clock.ts`.
 *
 * @param toFake The clocks and timers to fake, all of them unless said otherwise. Work
 *   that reads files needs the real `setImmediate`.
 */
export function useFakeAtlas(toFake?: FakeTimers): FakeAtlas {
  const atlas = new FakeAtlas();
  beforeEach(() => {
    clock += 24 * 3_600_000;
    vi.useFakeTimers({ now: clock, ...(toFake && { toFake }) });
    atlas.install();
  });
  afterEach(() => {
    atlas.restore();
    vi.useRealTimers();
    expect(atlas.unanswered).toEqual([]);
  });
  return atlas;
}

/**
 * Loads a module with an empty cache, no request on its way, and a rested queue,
 * which all live as long as the modules do.
 */
export function importFresh<T>(load: () => Promise<T>): Promise<T> {
  vi.resetModules();
  return load();
}

// ── Replies ─────────────────────────────────────────────────────────────

type Body = ConstructorParameters<typeof Response>[0];

/** Sends a body, with status 200 unless said otherwise. */
export const sends =
  (body: Body, init?: ResponseInit): Reply =>
  () =>
    new Response(body, init);

/** An error page of HPA's web server. */
export const fails = (status: number, headers?: Record<string, string>): Reply =>
  sends(NOT_FOUND_PAGE, { status, headers: { 'content-type': 'text/html', ...headers } });

/** No answer at all. */
export const hangs: Reply = () => new Promise<never>(() => undefined);

/** The start of a body, and then nothing more. */
export const stalls =
  (start: string): Reply =>
  ({ signal }) =>
    new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(start));
          signal.addEventListener('abort', () => controller.error(signal.reason), { once: true });
        },
      }),
    );

/** A connection that breaks. */
export const drops: Reply = ({ url }) => {
  throw new TypeError(`fetch failed: ${url}`);
};

/** The reply, after a time on the faked clock. */
export const delayed =
  (delayMs: number, reply: Reply): Reply =>
  async (request) => {
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    return await reply(request);
  };

// ── Searches ────────────────────────────────────────────────────────────

const GENES_ONLY = /^external_id:([^\s;]+)$/;

/** What was asked of the search API, not percent-encoded. */
export function readSearch(url: string): { columns: string[]; genes: string[]; search: string } {
  const { searchParams } = new URL(url);
  const search = searchParams.get('search') ?? '';
  return {
    search,
    genes: /external_id:([^\s;]+)/.exec(search)?.[1]?.split(',') ?? [],
    // `searchParams` reads a plus sign as a space, as HPA does.
    columns: searchParams.get('columns')?.split(',') ?? [],
  };
}

/** Answers a search from a table, as `answerSearches` does for every search. */
export const finds =
  (table: SearchTable): Reply =>
  (request) =>
    findRows(request, table);

function findRows({ method, url }: AtlasRequest, table: SearchTable): Response {
  const { search, columns } = readSearch(url);
  const ids =
    table.matches && Object.hasOwn(table.matches, search)
      ? table.matches[search]
      : GENES_ONLY.exec(search)?.[1]?.split(',');
  if (!ids) throw new Error(`The table has no answer to the search "${search}".`);

  const found = table.rows.filter(
    ({ Ensembl: id }) =>
      typeof id === 'string' && ids.includes(id) && !table.withoutGenes?.includes(id),
  );
  const headers = {
    'content-type': method === 'HEAD' ? 'text/html; charset=UTF-8' : 'application/json',
    'x-total-results': String(found.length),
  };
  if (method === 'HEAD') return new Response(null, { headers });

  // HPA passes over a specifier it doesn't know.
  const wanted = columns
    .flatMap((column) => table.columns.get(column) ?? [])
    .filter((header) => !table.withoutHeaders?.includes(header));
  return Response.json(
    found.map((row) => pickCells(row, wanted)),
    { headers },
  );
}

/** @throws {Error} for a cell that was never captured, which isn't the same as one without a value. */
function pickCells(row: SearchJsonRow, wanted: readonly string[]): SearchJsonRow {
  const sentAs = new Map(Object.keys(row).map((key) => [key.trim(), key]));
  return Object.fromEntries(
    wanted.map((header) => {
      const key = sentAs.get(header);
      if (key === undefined) throw new Error(`The row of ${row.Gene} has no "${header}".`);
      return [key, row[key] ?? null];
    }),
  );
}
