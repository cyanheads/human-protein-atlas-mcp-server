/**
 * @fileoverview One deadline for everything a tool call, a shared load, or a
 * script run waits on: queueing, retries, and reading bodies.
 * @module services/atlas/call-budget
 */

import { abortReason } from './failures.js';

/** Leaves room inside the 60 s most MCP clients wait for a tool. */
export const CALL_BUDGET_MS = 50_000;

/** Dispose it when the work is done, which clears its timer. */
export interface CallBudget extends Disposable {
  /** Never negative. */
  remainingMs(): number;
  /** Aborts when the time is used, with a `TimeoutError`, or when the caller leaves, with their reason. */
  readonly signal: AbortSignal;
}

/**
 * Starts the clock.
 *
 * @param signal The caller's own cancellation.
 */
export function startBudget(signal?: AbortSignal, totalMs: number = CALL_BUDGET_MS): CallBudget {
  const endsAt = performance.now() + totalMs;
  const deadline = new AbortController();
  const timer = setTimeout(
    () => deadline.abort(new DOMException('The time for this call is used up.', 'TimeoutError')),
    totalMs,
  );
  return {
    signal: signal ? AbortSignal.any([signal, deadline.signal]) : deadline.signal,
    remainingMs: () => Math.max(0, endsAt - performance.now()),
    [Symbol.dispose]: () => clearTimeout(timer),
  };
}

/**
 * Waits for work that others may be waiting for too. When the signal aborts, only
 * this wait ends.
 *
 * @throws {McpError} `deadline_exceeded` when the time is used up, or the caller's
 *   own reason when they left.
 */
export async function waitFor<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  const { promise: left, reject } = Promise.withResolvers<never>();
  const leave = () => reject(abortReason(signal));
  if (signal.aborted) leave();
  else signal.addEventListener('abort', leave, { once: true });
  try {
    // Always races, so that a failure of the work is handled even when the caller has left.
    return await Promise.race([left, work]);
  } finally {
    signal.removeEventListener('abort', leave);
  }
}
