/**
 * @fileoverview The reasons a request to HPA fails with, and how the framework's
 * failures map to them. `http-client.ts` applies the mapping.
 * @module services/atlas/failures
 */

import {
  JsonRpcErrorCode,
  McpError,
  notFound,
  rateLimited,
  serializationError,
  serviceUnavailable,
  timeout,
} from '@cyanheads/mcp-ts-core/errors';
import type { RequestKind } from './types.js';

/** What was wrong with a body that arrived with a success status. */
type BodyFault = 'cut_off' | 'web_page';

const FAULT_TEXT: Readonly<Record<BodyFault, string>> = {
  cut_off: 'a cut-off answer',
  web_page: 'a web page instead of data',
};

/** HPA has no picture at an address its own record lists, or serves something else there. */
export class NoPicture extends Error {
  override readonly name = 'NoPicture';
  readonly reason: 'missing' | 'not_an_image';

  constructor(reason: NoPicture['reason']) {
    super(reason === 'missing' ? 'HPA has no such picture.' : 'HPA sent something else.');
    this.reason = reason;
  }
}

/** The `reason` an error carries, when it is one of this server's. */
export const reasonOf = (error: unknown): unknown =>
  error instanceof McpError ? error.data?.reason : undefined;

/** A bad body is transient, so thrown inside an attempt it is retried. */
export const badBody = (fault: BodyFault): McpError =>
  serviceUnavailable(`The Human Protein Atlas sent ${FAULT_TEXT[fault]}.`, {
    reason: 'upstream_unavailable',
    fault,
  });

/** HPA no longer returns something in the form this server reads. Never retried. */
export const upstreamChanged = (
  what: string,
  data: Readonly<Record<string, unknown>> = {},
  cause?: unknown,
): McpError =>
  serializationError(
    `${what} Check for a newer version of this server.`,
    { reason: 'upstream_changed', ...data },
    { cause },
  );

const deadlineExceeded = (cause: unknown): McpError =>
  timeout(
    'The time for this call ended before the Human Protein Atlas had answered. Repeat the call: what was already read is kept.',
    { reason: 'deadline_exceeded' },
    { cause },
  );

export const shuttingDown = (): McpError =>
  serviceUnavailable(
    'This server is shutting down and sends no more requests. Repeat the call once it has restarted.',
    { reason: 'upstream_unavailable' },
  );

const isTimeoutError = (value: unknown): boolean =>
  value instanceof Error && value.name === 'TimeoutError';

/**
 * What an aborted budget means to whoever waits on it: `deadline_exceeded` when
 * its time ran out, else the caller's own reason, untouched.
 */
export const abortReason = (signal: AbortSignal): unknown =>
  isTimeoutError(signal.reason) ? deadlineExceeded(signal.reason) : signal.reason;

export interface FailedRequest {
  /** Requests sent, which leaves out the ones that never got a slot. */
  readonly attempts: number;
  readonly budget: AbortSignal;
  /** Milliseconds until the pacer sends again after a 429. */
  readonly cooldownMs: number;
  readonly kind: RequestKind;
  /** Longest a single attempt may take. */
  readonly timeoutMs: number;
}

/** The error to report for whatever `withRetry`, the pacer, or `fetchWithTimeout` raised. */
export function classifyFailure(error: unknown, request: FailedRequest): unknown {
  if (request.budget.aborted) return abortReason(request.budget);
  if (isTimeoutError(error)) return deadlineExceeded(error);
  if (!(error instanceof McpError)) return error;

  const { reason, errorSource, status, fault } = error.data ?? {};
  if (reason === 'retry_deadline_exceeded' || errorSource === 'FetchSignalTimeout') {
    return deadlineExceeded(error);
  }
  // Already final: thrown inside the attempt with a reason that isn't retried.
  if (reason === 'upstream_changed') return error;

  switch (error.code) {
    case JsonRpcErrorCode.RateLimited:
      return busy(error, request.cooldownMs);
    // Only a disposed pacer cancels a request whose caller is still there.
    case JsonRpcErrorCode.RequestCancelled:
      return shuttingDown();
    case JsonRpcErrorCode.ServiceUnavailable:
    case JsonRpcErrorCode.Timeout:
      return request.kind === 'picture' && fault === 'web_page'
        ? new NoPicture('not_an_image')
        : unavailable(error, request);
    // HPA turned this server away, which says nothing about the form of its data.
    case JsonRpcErrorCode.Forbidden:
    case JsonRpcErrorCode.Unauthorized:
      return unavailable(error, request);
    default:
      return status === 404
        ? missing(error, request.kind)
        : upstreamChanged(
            typeof status === 'number'
              ? `The Human Protein Atlas refused a request (HTTP ${status}).`
              : 'The Human Protein Atlas sent a request somewhere this server does not follow.',
            typeof status === 'number' ? { status } : {},
            error,
          );
  }
}

/** A gene HPA doesn't have is answered in plain text; a wrong address with an HTML page. */
function missing(error: McpError, kind: RequestKind): Error {
  if (kind === 'picture') return new NoPicture('missing');
  const { body } = error.data ?? {};
  if (kind === 'xml' && typeof body === 'string' && /^\s*Unknown gene\b/.test(body)) {
    return notFound(
      'The Human Protein Atlas has no record of this gene. Find the gene by name first.',
      { reason: 'gene_not_found' },
      { cause: error },
    );
  }
  return upstreamChanged(
    'The Human Protein Atlas has nothing at an address this server reads (HTTP 404).',
    { status: 404 },
    error,
  );
}

/** HPA answered 429, or no request slot opens in the time left. */
function busy(error: McpError, cooldownMs: number): McpError {
  const isShed = error.data?.reason === 'pacer_shed';
  const retryAfter = Math.max(
    1,
    Math.ceil(cooldownMs / 1000),
    retryAfterSeconds(error.data?.retryAfter),
  );
  return rateLimited(
    `${
      isShed
        ? 'Too many requests are waiting for the Human Protein Atlas.'
        : 'The Human Protein Atlas is limiting requests (HTTP 429).'
    } Repeat the call in ${retryAfter} seconds.`,
    { reason: 'upstream_busy', retryAfter, ...(!isShed && { status: 429 }) },
    { cause: error },
  );
}

/** Reads both forms of `Retry-After`: seconds, and a date. 0 without a readable one. */
function retryAfterSeconds(value: unknown): number {
  if (typeof value === 'number') return Math.ceil(value);
  if (typeof value !== 'string') return 0;
  if (/^\s*\d+\s*$/.test(value)) return Number(value);
  const date = Date.parse(value);
  return Number.isNaN(date) ? 0 : Math.max(0, Math.ceil((date - Date.now()) / 1000));
}

function unavailable(error: McpError, { attempts, timeoutMs }: FailedRequest): McpError {
  const { status, fault, errorSource } = error.data ?? {};
  const what =
    fault === 'cut_off' || fault === 'web_page'
      ? FAULT_TEXT[fault]
      : typeof status === 'number'
        ? `HTTP ${status}`
        : errorSource === 'FetchTimeout'
          ? `no complete answer within ${timeoutMs / 1000} seconds`
          : 'the connection failed';
  return serviceUnavailable(
    `The Human Protein Atlas is not answering properly after ${attempts} ${attempts === 1 ? 'attempt' : 'attempts'}: ${what}. Repeat the call in a minute.`,
    {
      reason: 'upstream_unavailable',
      attempts,
      ...(typeof status === 'number' && { status }),
    },
    { cause: error },
  );
}
