/**
 * @fileoverview The only module that calls `fetch`: pacing, retries, body checks,
 * and the reasons a failure is reported with.
 * @module services/atlas/http-client
 */

import { McpError } from '@cyanheads/mcp-ts-core/errors';
import {
  createPacer,
  defaultIsTransient,
  fetchWithTimeout,
  type RequestContext,
  withExtra,
  withRetry,
} from '@cyanheads/mcp-ts-core/utils';
import { BODY_READERS } from './body-readers.js';
import type { CallBudget } from './call-budget.js';
import { classifyFailure, shuttingDown, upstreamChanged } from './failures.js';
import { abortSharedLoads } from './shared-loads.js';
import type { AtlasResponse, RequestKind } from './types.js';

/** Where pages, records, searches, and files are. The versioned host redirects here. */
export const ATLAS_ORIGIN = 'https://www.proteinatlas.org';

const MB = 1_000_000;

interface KindRules {
  /** Largest body accepted. */
  readonly maxBytes: number;
  /** Longest one attempt may take, its body included. */
  readonly timeoutMs: number;
}

const KIND_RULES: Readonly<Record<RequestKind, KindRules>> = {
  count: { timeoutMs: 10_000, maxBytes: 0 },
  page: { timeoutMs: 10_000, maxBytes: 4 * MB },
  options: { timeoutMs: 10_000, maxBytes: 4 * MB },
  search: { timeoutMs: 25_000, maxBytes: 64 * MB },
  genome: { timeoutMs: 40_000, maxBytes: 64 * MB },
  xml: { timeoutMs: 20_000, maxBytes: 32 * MB },
  picture: { timeoutMs: 15_000, maxBytes: 4 * MB },
  file: { timeoutMs: 45_000, maxBytes: 64 * MB },
};

/** Statuses that are an ordinary answer: a gene, a medium copy, or a query HPA doesn't have. */
const EXPECTED_STATUSES = [400, 404];

/** Kept back from the wait for a slot, so that a request that gets one has time to run. */
const SLOT_RESERVE_MS = 3000;

/** One queue for every host of the atlas, and every caller in the process. */
const pacer = createPacer({
  name: 'proteinatlas',
  minStartGapMs: 1000,
  maxConcurrent: 2,
  maxQueueDepth: 40,
  cooldown: { baseMs: 5000, maxMs: 60_000 },
});

/**
 * Fetches one address and checks its body, within the budget. Reading and
 * checking are part of the attempt, so a cut-off body or a web page where data
 * was expected is retried like an outage.
 *
 * @throws {McpError} `upstream_unavailable`, `upstream_busy`, `deadline_exceeded`,
 *   `upstream_changed` (with `data.status` when HPA refused the request), or, for
 *   a gene record, `gene_not_found`.
 * @throws {NoPicture} for a picture HPA doesn't have. It is a result, not a failure.
 * @throws the caller's own cancellation, as it came.
 */
export async function atlasGet<K extends RequestKind>(
  url: string,
  kind: K,
  budget: CallBudget,
  ctx: RequestContext,
): Promise<AtlasResponse<K>> {
  const { timeoutMs } = KIND_RULES[kind];
  const context = withExtra(ctx, { atlasRequest: kind });
  let attempts = 0;
  try {
    return await withRetry(
      ({ signal, remainingMs }) =>
        pacer.run(
          (slotSignal) => {
            attempts += 1;
            return attempt(url, kind, slotSignal, context);
          },
          { signal, maxWaitMs: Math.max(0, remainingMs - SLOT_RESERVE_MS) },
        ),
      {
        operation: `atlas ${kind}`,
        context,
        maxRetries: 2,
        baseDelayMs: 1000,
        maxDelayMs: 8000,
        // The pacer already spaces the callers of this process.
        jitter: 0,
        signal: budget.signal,
        deadlineMs: budget.remainingMs(),
        // The default retries every error that isn't the framework's, this server's bugs included.
        isTransient: (error) => error instanceof McpError && defaultIsTransient(error),
      },
    );
  } catch (error) {
    throw classifyFailure(error, {
      attempts,
      budget: budget.signal,
      cooldownMs: pacer.cooldown.remainingMs,
      kind,
      timeoutMs,
    });
  }
}

async function attempt<K extends RequestKind>(
  url: string,
  kind: K,
  signal: AbortSignal,
  context: RequestContext,
): Promise<AtlasResponse<K>> {
  const { timeoutMs, maxBytes } = KIND_RULES[kind];
  const response = await fetchWithTimeout(url, timeoutMs, context, {
    method: kind === 'count' ? 'HEAD' : 'GET',
    signal,
    expectedStatuses: EXPECTED_STATUSES,
  });
  if (!isAtlasAddress(response.url || url)) {
    await response.body?.cancel();
    throw upstreamChanged('The Human Protein Atlas sent a request on to another site.');
  }
  const { body, bytes } = await BODY_READERS[kind](response, maxBytes);
  const etag = response.headers.get('etag');
  const lastModified = response.headers.get('last-modified');
  return { body, bytes, ...(etag && { etag }), ...(lastModified && { lastModified }) };
}

function isAtlasAddress(address: string): boolean {
  const { protocol, hostname } = new URL(address);
  return protocol === 'https:' && /(?:^|\.)proteinatlas\.org$/.test(hostname);
}

/**
 * Stops the queue and every shared load. Requests made afterwards fail at once
 * with `upstream_unavailable`.
 */
export function disposeAtlasClient(): void {
  abortSharedLoads(shuttingDown());
  pacer.dispose();
}
