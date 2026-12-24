/**
 * @fileoverview Tests for requests to HPA: what each answer means to the caller, how
 * often and when it is tried again, and how requests are spaced.
 * @module tests/services/atlas/http-client.test
 */

import { JsonRpcErrorCode, McpError } from '@cyanheads/mcp-ts-core/errors';
import { createMockContext } from '@cyanheads/mcp-ts-core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { startBudget } from '@/services/atlas/call-budget.js';
import { classifyFailure } from '@/services/atlas/failures.js';
import type { RequestKind } from '@/services/atlas/types.js';
import { flush, settle, settleError } from '../../helpers/clock.js';
import {
  delayed,
  drops,
  fails,
  hangs,
  importFresh,
  type Reply,
  sends,
  stalls,
  useFakeAtlas,
} from '../../helpers/fake-atlas.js';
import {
  geneRecordXml,
  NOT_FOUND_PAGE,
  PICTURES,
  UNKNOWN_GENE_TEXT,
} from '../../helpers/fixtures.js';

const URL_OF: Readonly<Record<RequestKind, string>> = {
  count: 'https://www.proteinatlas.org/api/search_download.php?search=chromosome:1',
  file: 'https://www.proteinatlas.org/download/tsv/cancer_data.tsv.zip',
  genome: 'https://www.proteinatlas.org/api/search_download.php?search=',
  options: 'https://www.proteinatlas.org/search/options',
  page: 'https://www.proteinatlas.org/about/help/dataaccess',
  picture: 'https://images.proteinatlas.org/76165/166123_A_1_3_medium.jpg',
  search: 'https://www.proteinatlas.org/api/search_download.php?search=chromosome:2',
  xml: 'https://www.proteinatlas.org/ENSG00000186092.xml',
};

const RECORD = geneRecordXml('OR4F5');
const PAGE = '<!DOCTYPE html>\n<html lang="en"><body>The Human Protein Atlas</body></html>\n';
/** The first local header of a ZIP, its content, and an end record with a two-byte comment. */
const ZIP = Uint8Array.from([
  ...[0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4, 5, 6, 7, 8],
  ...[0x50, 0x4b, 0x05, 0x06, ...new Array<number>(16).fill(0), 2, 0, 0x6f, 0x6b],
]);

/** An answer each kind accepts. */
const GOOD: Readonly<Record<RequestKind, Reply>> = {
  count: sends(null, { headers: { 'x-total-results': '41' } }),
  file: sends(ZIP),
  genome: sends('[{"Gene":"OR4F5"}]'),
  options: sends('\n<option value="Testis">Testis</option>\n'),
  page: sends(PAGE),
  picture: sends(PICTURES.multiplexCrop),
  search: sends('[{"Gene":"OR4F5"}]'),
  xml: sends(RECORD),
};

const atlas = useFakeAtlas();
let client: typeof import('@/services/atlas/http-client.js');

beforeEach(async () => {
  client = await importFresh(() => import('@/services/atlas/http-client.js'));
});

const get = (kind: RequestKind, budget = startBudget(), url = URL_OF[kind]) =>
  client.atlasGet(url, kind, budget, createMockContext());

/** Answers a kind's address with the replies in turn. */
const answer = (kind: RequestKind, ...replies: [Reply, ...Reply[]]) =>
  atlas.on(URL_OF[kind], ...replies);

describe('an answer HPA gives', () => {
  it.each<[RequestKind, unknown, number]>([
    ['count', 41, 0],
    ['file', ZIP, 36],
    ['genome', [{ Gene: 'OR4F5' }], 18],
    ['options', '<option value="Testis">Testis</option>', 40],
    ['page', PAGE, 76],
    ['picture', PICTURES.multiplexCrop, 12_239],
    ['search', [{ Gene: 'OR4F5' }], 18],
    ['xml', RECORD, 1275],
  ])('reads a %s in one request', async (kind, body, bytes) => {
    answer(kind, GOOD[kind]);
    await expect(settle(get(kind))).resolves.toEqual({ body, bytes });
    expect(atlas.requests).toHaveLength(1);
    expect(atlas.requests[0]?.method).toBe(kind === 'count' ? 'HEAD' : 'GET');
  });

  it('reads an empty search result as no rows', async () => {
    answer('search', sends('[]'));
    await expect(settle(get('search'))).resolves.toMatchObject({ body: [] });
  });

  it('reads zero matches as a count of 0', async () => {
    answer('count', sends(null, { headers: { 'x-total-results': '0' } }));
    await expect(settle(get('count'))).resolves.toMatchObject({ body: 0 });
  });

  it('reads an empty option list as no options', async () => {
    answer('options', sends(''));
    await expect(settle(get('options'))).resolves.toEqual({ body: '', bytes: 0 });
  });

  it('passes on what tells one version of a file from the next', async () => {
    const lastModified = 'Wed, 11 Nov 2026 08:00:00 GMT';
    answer('file', sends(ZIP, { headers: { etag: '"17c"', 'last-modified': lastModified } }));
    await expect(settle(get('file'))).resolves.toMatchObject({ etag: '"17c"', lastModified });
  });

  it('accepts a compressed body, whose stated length is another one', async () => {
    const headers = { 'content-encoding': 'gzip', 'content-length': '999999' };
    answer('xml', sends(RECORD, { headers }));
    await expect(settle(get('xml'))).resolves.toMatchObject({ body: RECORD });
  });

  it('reads letters that are split between two chunks', async () => {
    const bytes = new TextEncoder().encode('[{"Gene":"Sjögren"}]');
    const middle = bytes.indexOf(0xc3) + 1;
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(bytes.slice(0, middle));
        controller.enqueue(bytes.slice(middle));
        controller.close();
      },
    });
    answer('search', () => new Response(body));
    await expect(settle(get('search'))).resolves.toMatchObject({ body: [{ Gene: 'Sjögren' }] });
  });

  it('accepts a PNG', async () => {
    const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]);
    answer('picture', sends(png));
    await expect(settle(get('picture'))).resolves.toMatchObject({ body: png });
  });
});

describe('an answer that is worth another try', () => {
  const cutPicture = sends(PICTURES.multiplexCrop.slice(0, 5000), {
    headers: { 'content-length': '12239' },
  });
  const WEB_PAGE = 'a web page instead of data';
  const CUT_OFF = 'a cut-off answer';

  it.each<[what: string, RequestKind, Reply, says: string]>([
    ['a web page in place of rows', 'search', sends(NOT_FOUND_PAGE), WEB_PAGE],
    ['a web page in place of every gene', 'genome', sends(NOT_FOUND_PAGE), WEB_PAGE],
    ['a web page in place of a record', 'xml', sends(NOT_FOUND_PAGE), WEB_PAGE],
    ['a web page in place of a file', 'file', sends(NOT_FOUND_PAGE), WEB_PAGE],
    ['a count without its header', 'count', sends(null), WEB_PAGE],
    [
      'a count that is no number',
      'count',
      sends(null, { headers: { 'x-total-results': '' } }),
      WEB_PAGE,
    ],
    ['rows that are cut off', 'search', sends('[{"Gene":"OR4F5"},{"Ge'), CUT_OFF],
    ['an empty body in place of rows', 'search', sends(''), CUT_OFF],
    ['a record that is cut off', 'xml', sends(RECORD.slice(0, 900)), CUT_OFF],
    [
      'a record that lacks its last tag',
      'xml',
      sends(RECORD.replace('</proteinAtlas>', '')),
      CUT_OFF,
    ],
    ['a page that is cut off', 'page', sends(PAGE.replace('</html>', '')), CUT_OFF],
    ['a web page in place of options', 'options', sends(NOT_FOUND_PAGE), WEB_PAGE],
    ['options that are plain text', 'options', sends('not options'), CUT_OFF],
    ['options that are cut off', 'options', sends('<option>Testis</opt'), CUT_OFF],
    ['a file that is cut off', 'file', sends(ZIP.slice(0, 12)), CUT_OFF],
    ['a picture that is cut off', 'picture', cutPicture, CUT_OFF],
    ['an empty picture', 'picture', sends(''), CUT_OFF],
    ['HTTP 500', 'search', fails(500), 'HTTP 500'],
    ['HTTP 502', 'xml', fails(502), 'HTTP 502'],
    ['HTTP 503', 'picture', fails(503), 'HTTP 503'],
    ['HTTP 504', 'file', fails(504), 'HTTP 504'],
    ['a connection that breaks', 'search', drops, 'the connection failed'],
  ])('asks three times after %s, then gives up', async (_what, kind, reply, says) => {
    answer(kind, reply);
    const error = await settleError(get(kind));
    expect(error).toMatchObject({
      code: JsonRpcErrorCode.ServiceUnavailable,
      message: `The Human Protein Atlas is not answering properly after 3 attempts: ${says}. Repeat the call in a minute.`,
      data: { reason: 'upstream_unavailable', attempts: 3 },
    });
    expect(atlas.times).toEqual([0, 1000, 3000]);
  });

  it.each<[what: string, bad: Reply]>([
    ['a web page', sends(NOT_FOUND_PAGE)],
    ['a cut-off body', sends('[{"Ge')],
    ['HTTP 503', fails(503)],
    ['a broken connection', drops],
  ])('serves the good answer that follows %s', async (_what, bad) => {
    answer('search', bad, bad, GOOD.search);
    await expect(settle(get('search'))).resolves.toMatchObject({ body: [{ Gene: 'OR4F5' }] });
    expect(atlas.times).toEqual([0, 1000, 3000]);
  });

  it.each<[RequestKind, seconds: number]>([
    ['count', 10],
    ['page', 10],
    ['options', 10],
    ['picture', 15],
    ['xml', 20],
    ['search', 25],
    ['genome', 40],
    ['file', 45],
  ])('gives up on one attempt at a %s after %i seconds', async (kind, seconds) => {
    answer(kind, hangs, GOOD[kind]);
    await settle(get(kind));
    expect(atlas.times).toEqual([0, (seconds + 1) * 1000]);
    expect(atlas.requests[0]?.signal.aborted).toBe(true);
  });

  it('counts the time a body takes to the attempt', async () => {
    answer('xml', stalls(RECORD.slice(0, 900)), GOOD.xml);
    await expect(settle(get('xml'))).resolves.toMatchObject({ body: RECORD });
    expect(atlas.times).toEqual([0, 21_000]);
  });

  it('reports attempts that all ran out of time as an outage', async () => {
    answer('count', hangs);
    await expect(settleError(get('count'))).resolves.toMatchObject({
      message: expect.stringContaining('after 3 attempts: no complete answer within 10 seconds.'),
      data: { reason: 'upstream_unavailable', attempts: 3 },
    });
    expect(atlas.times).toEqual([0, 11_000, 23_000]);
  });
});

describe('an answer that would be the same again', () => {
  it.each<[status: number, RequestKind]>([
    [400, 'search'],
    [400, 'count'],
    [404, 'search'],
    [404, 'xml'],
    [404, 'file'],
    [414, 'search'],
  ])('takes HTTP %i for a %s as a change of HPA', async (status, kind) => {
    answer(kind, fails(status));
    await expect(settleError(get(kind))).resolves.toMatchObject({
      code: JsonRpcErrorCode.SerializationError,
      message: expect.stringContaining(`HTTP ${status}`),
      data: { reason: 'upstream_changed', status },
    });
    expect(atlas.requests).toHaveLength(1);
  });

  // It says who may ask, not that the data has another form: no newer version of this server would help.
  it.each([401, 403])('takes HTTP %i as HPA not answering this server', async (status) => {
    answer('search', fails(status));
    await expect(settleError(get('search'))).resolves.toMatchObject({
      code: JsonRpcErrorCode.ServiceUnavailable,
      message: expect.stringContaining(`after 1 attempt: HTTP ${status}.`),
      data: { reason: 'upstream_unavailable', status, attempts: 1 },
    });
    expect(atlas.requests).toHaveLength(1);
  });

  it('knows a gene HPA does not hold by the plain text of the 404', async () => {
    const headers = { 'content-type': 'text/html; charset=UTF-8' };
    answer('xml', sends(UNKNOWN_GENE_TEXT, { status: 404, headers }));
    await expect(settleError(get('xml'))).resolves.toMatchObject({
      code: JsonRpcErrorCode.NotFound,
      data: { reason: 'gene_not_found' },
    });
    expect(atlas.requests).toHaveLength(1);
  });

  it('gives a missing picture as a result of its own', async () => {
    answer('picture', fails(404));
    await expect(settleError(get('picture'))).resolves.toMatchObject({
      name: 'NoPicture',
      reason: 'missing',
    });
    expect(atlas.requests).toHaveLength(1);
  });

  it('asks again for a picture that came as a page, then says it is none', async () => {
    answer('picture', sends(NOT_FOUND_PAGE));
    await expect(settleError(get('picture'))).resolves.toMatchObject({
      name: 'NoPicture',
      reason: 'not_an_image',
    });
    expect(atlas.times).toEqual([0, 1000, 3000]);
  });

  it('takes a file of another type for no picture at once', async () => {
    answer('picture', sends('GIF89a'));
    await expect(settleError(get('picture'))).resolves.toMatchObject({ reason: 'not_an_image' });
    expect(atlas.requests).toHaveLength(1);
  });

  it.each(['{"Gene":"OR4F5"}', 'null', '["OR4F5"]', '[[1]]', '[null]'])(
    'takes %s for a changed search API',
    async (body) => {
      answer('search', sends(body));
      await expect(settleError(get('search'))).resolves.toMatchObject({
        data: { reason: 'upstream_changed' },
      });
      expect(atlas.requests).toHaveLength(1);
    },
  );

  it.each<[RequestKind, limitMb: number]>([
    ['page', 4],
    ['options', 4],
    ['picture', 4],
    ['xml', 16],
    ['search', 64],
    ['genome', 80],
    ['file', 64],
  ])('stops the download of a %s over %i MB', async (kind, limitMb) => {
    const megabyte = new Uint8Array(1_000_000).fill(0x20);
    let sent = 0;
    const cancelled = vi.fn();
    const body = new ReadableStream(
      {
        pull(controller) {
          sent += 1;
          controller.enqueue(megabyte);
        },
        cancel: cancelled,
      },
      { highWaterMark: 0 },
    );
    answer(kind, () => new Response(body));
    await expect(settleError(get(kind))).resolves.toMatchObject({
      message: expect.stringContaining(`more than ${limitMb} MB`),
      data: { reason: 'upstream_changed' },
    });
    expect(sent).toBeLessThanOrEqual(limitMb + 2);
    expect(cancelled).toHaveBeenCalledOnce();
    expect(atlas.requests).toHaveLength(1);
  });

  it('accepts a body of exactly the limit', async () => {
    const picture = new Uint8Array(4_000_000);
    picture.set([0xff, 0xd8, 0xff]);
    answer('picture', sends(picture));
    await expect(settle(get('picture'))).resolves.toMatchObject({ bytes: 4_000_000 });
  });
});

describe('what an error shows', () => {
  it.each<[what: string, RequestKind, Reply]>([
    ['a refusal', 'search', fails(400)],
    ['an outage', 'search', fails(503)],
    ['a broken connection', 'search', drops],
    ['a rate limit', 'search', fails(429)],
    ['a missing address', 'xml', fails(404)],
  ])('keeps the address and the page of %s to itself', async (_what, kind, reply) => {
    answer(kind, reply);
    const error = await settleError(get(kind));
    if (!(error instanceof McpError)) throw error;
    const shown = `${error.message} ${JSON.stringify(error.data)}`;
    expect(shown).not.toMatch(/https?:|chromosome|ENSG|Not Found|DOCTYPE|retry deadline/);
  });
});

describe('redirects', () => {
  const redirectsTo = (location: string): Reply =>
    sends(null, { status: 302, headers: { location } });

  it('follows one from the host of a release to the main host', async () => {
    const versioned = 'https://v26.proteinatlas.org/ENSG00000186092.xml';
    atlas.on(versioned, redirectsTo(URL_OF.xml)).on(URL_OF.xml, GOOD.xml);
    await expect(settle(get('xml', startBudget(), versioned))).resolves.toMatchObject({
      body: RECORD,
    });
  });

  it.each([
    'https://example.org/ENSG00000186092.xml',
    'https://proteinatlas.org.example.org/ENSG00000186092.xml',
    'https://notproteinatlas.org/ENSG00000186092.xml',
    'http://www.proteinatlas.org/moved/ENSG00000186092.xml',
  ])('sends nothing to %s', async (location) => {
    atlas.on(URL_OF.xml, redirectsTo(location)).on(location, GOOD.xml);
    await expect(settleError(get('xml'))).resolves.toMatchObject({
      code: JsonRpcErrorCode.SerializationError,
      data: { reason: 'upstream_changed' },
    });
    expect(atlas.requests).toHaveLength(1);
  });

  it('gives up on an address that leads to itself', async () => {
    answer('page', redirectsTo(URL_OF.page));
    await expect(settleError(get('page'))).resolves.toMatchObject({
      data: { reason: 'upstream_changed' },
    });
  });
});

describe('the time for a call', () => {
  it('ends an attempt that is still running', async () => {
    answer('search', hangs);
    const error = await settleError(get('search', startBudget(undefined, 6000)));
    expect(error).toMatchObject({
      code: JsonRpcErrorCode.Timeout,
      data: { reason: 'deadline_exceeded' },
    });
    expect(performance.now()).toBe(6000);
    expect(atlas.requests).toHaveLength(1);
    expect(atlas.requests[0]?.signal.aborted).toBe(true);
  });

  it('ends at once when the wait for the next attempt would outlast it', async () => {
    answer('search', delayed(2000, fails(503)));
    const error = await settleError(get('search', startBudget(undefined, 6000)));
    expect(error).toMatchObject({ data: { reason: 'deadline_exceeded' } });
    // Sent at 0 and 3 s, answered at 5 s, and the next try would be at 7 s.
    expect(atlas.times).toEqual([0, 3000]);
    expect(performance.now()).toBe(5000);
  });

  it('is 50 seconds, for all attempts together', async () => {
    answer('file', hangs);
    await expect(settleError(get('file'))).resolves.toMatchObject({
      data: { reason: 'deadline_exceeded' },
    });
    expect(atlas.times).toEqual([0, 46_000]);
    expect(performance.now()).toBe(50_000);
  });

  it('is refused when it is already used up', async () => {
    const budget = startBudget(undefined, 1000);
    await vi.advanceTimersByTimeAsync(1000);
    await expect(settleError(get('search', budget))).resolves.toMatchObject({
      data: { reason: 'deadline_exceeded' },
    });
    expect(atlas.requests).toHaveLength(0);
  });

  it.each<[shape: string, error: unknown]>([
    [
      'the deadline of the retries',
      new McpError(JsonRpcErrorCode.Timeout, 'atlas search exceeded its deadline.', {
        reason: 'retry_deadline_exceeded',
      }),
    ],
    [
      'an attempt cut short by the deadline',
      new McpError(JsonRpcErrorCode.Timeout, 'fetch GET timed out.', {
        errorSource: 'FetchSignalTimeout',
      }),
    ],
    ['a request still in the queue', new DOMException('The time is used up.', 'TimeoutError')],
  ])('is reported alike for %s', (_shape, error) => {
    const { signal } = new AbortController();
    const request = { attempts: 1, cooldownMs: 0, kind: 'search', timeoutMs: 25_000 } as const;
    expect(classifyFailure(error, { ...request, budget: signal })).toMatchObject({
      code: JsonRpcErrorCode.Timeout,
      data: { reason: 'deadline_exceeded' },
    });
  });
});

describe('a caller who leaves', () => {
  const REASON = new Error('The client closed the call.');

  /** Sends the caller away at a moment, and gives what the call rejected with. */
  const leaveAt = async (ms: number, kind: RequestKind): Promise<unknown> => {
    const caller = new AbortController();
    setTimeout(() => caller.abort(REASON), ms);
    return await settleError(get(kind, startBudget(caller.signal)));
  };

  it('gets their own reason back during an attempt, which is stopped', async () => {
    answer('search', hangs);
    expect(await leaveAt(2000, 'search')).toBe(REASON);
    expect(performance.now()).toBe(2000);
    expect(atlas.requests[0]?.signal.aborted).toBe(true);
  });

  it('gets it between two attempts', async () => {
    answer('search', fails(503));
    expect(await leaveAt(500, 'search')).toBe(REASON);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(atlas.times).toEqual([0]);
  });

  it('gets it in the queue, and is never sent', async () => {
    answer('page', delayed(100, GOOD.page));
    answer('search', GOOD.search);
    const first = settle(get('page'));
    expect(await leaveAt(500, 'search')).toBe(REASON);
    await first;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(atlas.urls).toEqual([URL_OF.page]);
  });

  it('gets it before anything is sent when they had already left', async () => {
    const budget = startBudget(AbortSignal.abort(REASON));
    expect(await settleError(get('search', budget))).toBe(REASON);
    expect(atlas.requests).toHaveLength(0);
  });
});

describe('HTTP 429', () => {
  const limited = (retryAfter?: string): Reply =>
    fails(429, retryAfter === undefined ? {} : { 'retry-after': retryAfter });
  const inSeconds = (seconds: number) => new Date(Date.now() + seconds * 1000).toUTCString();

  it('is tried twice more, each time after a longer pause', async () => {
    answer('search', limited());
    await expect(settleError(get('search'))).resolves.toMatchObject({
      code: JsonRpcErrorCode.RateLimited,
      message:
        'The Human Protein Atlas is limiting requests (HTTP 429). Repeat the call in 20 seconds.',
      data: { reason: 'upstream_busy', retryAfter: 20, status: 429 },
    });
    // The pause is 5 s, then 10 s, and 20 s for whoever comes next.
    expect(atlas.times).toEqual([0, 5000, 15_000]);
  });

  it.each<[form: string, retryAfter: () => string]>([
    ['seconds', () => '7'],
    ['a date', () => inSeconds(7)],
  ])('waits as long as HPA says in %s', async (_form, retryAfter) => {
    answer('search', limited(retryAfter()), GOOD.search);
    await settle(get('search'));
    expect(atlas.times).toEqual([0, 7000]);
  });

  it.each<[form: string, retryAfter: () => string, seconds: number]>([
    ['seconds', () => '30', 30],
    ['a date', () => inSeconds(30), 30],
    ['more than the longest pause', () => '120', 120],
  ])('hands a wait over 8 seconds to the caller, given in %s', async (_form, value, seconds) => {
    answer('search', limited(value()));
    await expect(settleError(get('search'))).resolves.toMatchObject({
      data: { reason: 'upstream_busy', retryAfter: seconds },
    });
    expect(atlas.requests).toHaveLength(1);
  });

  it('holds back the other callers too', async () => {
    answer('search', limited('7'), GOOD.search);
    answer('xml', GOOD.xml);
    await settle(Promise.all([get('search'), get('xml')]));
    expect(atlas.requests.map(({ url, atMs }) => [url, atMs])).toEqual([
      [URL_OF.search, 0],
      [URL_OF.xml, 7000],
      [URL_OF.search, 8000],
    ]);
  });

  it('refuses a caller who has less time left than the pause takes', async () => {
    answer('search', limited('30'));
    await settleError(get('search'));
    const error = await settleError(get('xml', startBudget(undefined, 20_000)));
    expect(error).toMatchObject({
      message:
        'Too many requests are waiting for the Human Protein Atlas. Repeat the call in 30 seconds.',
      data: { reason: 'upstream_busy', retryAfter: 30 },
    });
    expect(atlas.urls).toEqual([URL_OF.search]);
  });
});

describe('the queue', () => {
  /** Sends a number of requests at once, each to an address of its own. */
  const sendMany = (count: number, reply: Reply) =>
    Array.from({ length: count }, (_, index) => {
      const url = `https://images.proteinatlas.org/76165/${index}.jpg`;
      atlas.on(url, reply);
      return get('picture', startBudget(), url);
    });

  it('sends one request a second, in order, whatever the host', async () => {
    answer('search', GOOD.search);
    answer('picture', GOOD.picture);
    answer('xml', GOOD.xml);
    await settle(Promise.all([get('search'), get('picture'), get('xml')]));
    expect(atlas.urls).toEqual([URL_OF.search, URL_OF.picture, URL_OF.xml]);
    expect(atlas.times).toEqual([0, 1000, 2000]);
  });

  it('has at most two requests on their way', async () => {
    await settle(Promise.all(sendMany(4, delayed(10_000, GOOD.picture))));
    expect(atlas.times).toEqual([0, 1000, 10_000, 11_000]);
  });

  it('holds forty requests, and refuses the next one at once', async () => {
    const requests = sendMany(42, GOOD.picture);
    const refused = requests.pop();
    if (!refused) throw new Error('No request was sent.');
    const isRefused = vi.fn();
    refused.catch(isRefused);
    await flush();
    expect(isRefused).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ reason: 'upstream_busy' }) }),
    );
    await settle(Promise.all(requests));
    expect(atlas.times.at(-1)).toBe(40_000);
  });

  it('refuses a request whose turn would come too late to be answered', async () => {
    const first = Promise.all(sendMany(2, delayed(12_000, GOOD.picture)));
    answer('search', GOOD.search);
    // Both slots are taken until 12 s, and 3 s of the 14 are kept for the request itself.
    const late = settleError(get('search', startBudget(undefined, 14_000)));
    await expect(late).resolves.toMatchObject({ data: { reason: 'upstream_busy' } });
    expect(performance.now()).toBe(11_000);
    await settle(first);
  });
});

describe('shutting down', () => {
  it('ends the queue, and lets nothing more out', async () => {
    answer('page', delayed(3000, GOOD.page));
    const running = get('page');
    const queued = get('search');
    await vi.advanceTimersByTimeAsync(500);
    client.disposeAtlasClient();
    const stopped = {
      code: JsonRpcErrorCode.ServiceUnavailable,
      message: expect.stringContaining('shutting down'),
      data: { reason: 'upstream_unavailable' },
    };
    await expect(settleError(queued)).resolves.toMatchObject(stopped);
    await expect(settleError(get('search'))).resolves.toMatchObject(stopped);
    await expect(settle(running)).resolves.toMatchObject({ body: PAGE });
    expect(atlas.urls).toEqual([URL_OF.page]);
  });
});
