/**
 * @fileoverview The `limit` and `offset` inputs and the cap on a page. The cap
 * isn't in the schema, so that a larger value is lowered with a notice instead of
 * failing validation.
 * @module mcp-server/shared/limits
 */

import { z } from '@cyanheads/mcp-ts-core';
import { validationError } from '@cyanheads/mcp-ts-core/errors';
import { createCounter } from '@cyanheads/mcp-ts-core/utils';
import { getServerConfig } from '@/config/server-config.js';
import type { RequestScope } from '@/services/vocabulary/types.js';

/** Said instead of Zod's "expected number, received string", which names no value to send. */
const NOT_WHOLE = 'Must be a whole number.';

const clampedLimits = createCounter(
  'hpa.limit.clamped',
  "Calls whose limit was lowered to the tool's cap",
);

/** Zod's own integer check would advertise a safe-integer maximum. */
const wholeNumber = (minimum: number) =>
  z.number(NOT_WHOLE).min(minimum).refine(Number.isInteger, NOT_WHOLE).meta({ type: 'integer' });

/** A number written as text as that number, and blank text as undefined. */
const readNumber = (value: unknown) => {
  if (typeof value !== 'string') return value;
  const text = value.trim();
  if (text === '') return;
  // A small p-value is written with an exponent.
  return /^-?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text) ? Number(text) : value;
};

/** @param description States the default and the cap, each once. */
export const limitInput = (fallback: number, description: string, minimum: 0 | 1 = 1) =>
  z.preprocess(readNumber, wholeNumber(minimum).default(fallback)).describe(description);

export const offsetInput = (
  description = 'Rows to skip. Pass next_offset from the last response, with every other input unchanged.',
) =>
  z
    .preprocess(
      readNumber,
      wholeNumber(0)
        .refine((offset) => offset <= Number.MAX_SAFE_INTEGER, 'Larger than any list.')
        .default(0),
    )
    .describe(description);

/** A number a form client may send as text or leave blank. */
export const numberInput = <T extends z.ZodType>(schema: T) => z.preprocess(readNumber, schema);

/**
 * The limit to run with. One over the cap is lowered, with a notice; with
 * `HPA_CLAMP_LIMITS=false` it is refused. A limit equal to the schema default
 * always passes, because the caller may not have chosen it.
 *
 * @param fallback The schema default.
 * @param counted What a limit counts, when it isn't the rows of the whole answer,
 *   such as `names for each gene and source`.
 * @throws {McpError} `limit_too_large` when clamping is off.
 */
export function applyLimit(
  scope: RequestScope,
  tool: string,
  requested: number,
  fallback: number,
  cap: number,
  counted?: string,
): number {
  if (requested <= cap) return requested;
  if (requested === fallback) return cap;
  const most = counted ? `${format(cap)} ${counted}` : format(cap);
  if (!getServerConfig().clampLimits) {
    throw validationError(
      `limit was ${format(requested)}, and this tool returns at most ${most} per call.`,
      { reason: 'limit_too_large', requested, cap },
    );
  }
  scope.ctx.log.info('Lowered a limit to the cap.', { tool, requested, cap });
  clampedLimits.add(1, { tool });
  scope.notices.push(
    `limit was ${format(requested)}; this tool returns at most ${most} per call. If the answer has a next_offset, pass it to continue.`,
  );
  return cap;
}

const format = (count: number) => count.toLocaleString('en-US');

/** `next_offset`, or undefined on the last page. */
export const nextOffset = (offset: number, returned: number, total: number): number | undefined =>
  returned > 0 && offset + returned < total ? offset + returned : undefined;

/** Says how many rows there are when `offset` is past the last one. */
export function noteOffsetPastEnd(scope: RequestScope, offset: number, total: number): void {
  if (offset > 0 && offset >= total && total > 0) {
    scope.notices.push(`offset ${format(offset)} is past the end: the total is ${format(total)}.`);
  }
}
