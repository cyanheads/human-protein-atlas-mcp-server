/**
 * @fileoverview Reads the parts of one answer side by side and keeps the ones that
 * worked, so a source that is down costs only itself.
 * @module mcp-server/shared/settle-parts
 */

import { JsonRpcErrorCode, McpError } from '@cyanheads/mcp-ts-core/errors';
import { reasonOf } from '@/services/atlas/failures.js';
import type { RequestScope } from '@/services/vocabulary/types.js';
import { everyOne } from '@/utils/word-lists.js';

export interface PartFailure<K> {
  readonly part: K;
  /** As the tools declare it, such as `upstream_unavailable`. */
  readonly reason: string;
  /** Seconds. */
  readonly retryAfter?: number;
}

export interface SettledParts<K, T> {
  readonly done: ReadonlyMap<K, T>;
  readonly failed: readonly PartFailure<K>[];
}

/**
 * Reads every part. Parts that finished before the call's time ran out are kept.
 *
 * @throws the caller's own cancellation; `ReleaseChanged`, a bug, or an error that is
 *   the caller's to fix, as it came; and the first failure when no part worked.
 */
export async function settleParts<K, T>(
  scope: RequestScope,
  parts: readonly K[],
  read: (part: K) => Promise<T>,
): Promise<SettledParts<K, T>> {
  const { done, failed, first } = await settle(scope, parts, read);
  if (failed.length > 0 && done.size === 0) throw first;
  noteFailures(scope, failed);
  return { done, failed };
}

/** As `settleParts`, for details of an answer that stands without any of them. */
export async function settleDetails<K, T>(
  scope: RequestScope,
  parts: readonly K[],
  read: (part: K) => Promise<T>,
): Promise<SettledParts<K, T>> {
  const { done, failed } = await settle(scope, parts, read);
  noteFailures(scope, failed);
  return { done, failed };
}

/** @returns also `first`, the first failure as it was thrown. */
async function settle<K, T>(
  { ctx }: RequestScope,
  parts: readonly K[],
  read: (part: K) => Promise<T>,
): Promise<SettledParts<K, T> & { first: unknown }> {
  const outcomes = await Promise.all(
    parts.map(async (part) => {
      const [outcome] = await Promise.allSettled([read(part)]);
      return { part, outcome };
    }),
  );
  ctx.signal.throwIfAborted();

  const done = new Map<K, T>();
  const failed: PartFailure<K>[] = [];
  let first: unknown;
  for (const { part, outcome } of outcomes) {
    if (outcome.status === 'fulfilled') {
      done.set(part, outcome.value);
      continue;
    }
    failed.push(describe(part, outcome.reason));
    first ??= outcome.reason;
  }
  return { done, failed, first };
}

function noteFailures({ ctx }: RequestScope, failed: readonly PartFailure<unknown>[]): void {
  for (const { reason } of failed) {
    ctx.log.warning('A part of the answer could not be read.', { reason });
  }
}

/**
 * What an answer lacks because it couldn't be read, and when to ask for it again.
 *
 * @param input The input that takes the parts by name, such as `sources`.
 */
export function describeUnavailable(
  failed: readonly PartFailure<string>[],
  input: string,
): string[] {
  if (failed.length === 0) return [];
  const names = everyOne.format(failed.map(({ part }) => part));
  const lacks = `This answer lacks ${names}, which could not be read.`;
  if (failed.every(({ reason }) => reason === 'upstream_changed')) {
    return [`${lacks} Asking again gives the same: HPA no longer sends it in the expected form.`];
  }
  const when = whenToAskAgain(failed.map(({ retryAfter }) => retryAfter));
  return [
    `${lacks} Ask for ${failed.length === 1 ? 'it' : 'them'} again ${when} by name in ${input}.`,
  ];
}

/**
 * When to ask again, as words in a sentence: after the longest wait any failure names.
 *
 * @param waits Seconds.
 */
export function whenToAskAgain(waits: readonly (number | undefined)[]): string {
  const wait = Math.max(...waits.map((seconds) => seconds ?? 0));
  return wait > 0 ? `in ${wait.toLocaleString('en-US')} seconds` : 'in a minute';
}

/** Only a failure of HPA's or of a data file is one the rest of an answer can stand beside. */
function describe<K>(part: K, error: unknown): PartFailure<K> {
  const reason = reasonOf(error);
  if (
    !(error instanceof McpError) ||
    typeof reason !== 'string' ||
    error.code === JsonRpcErrorCode.ValidationError
  ) {
    throw error;
  }
  const { retryAfter } = error.data ?? {};
  return { part, reason, ...(typeof retryAfter === 'number' && { retryAfter }) };
}
