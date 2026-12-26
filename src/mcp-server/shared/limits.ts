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

/** Hard schema ceiling for gene lists on tools that read up to a per-call cap and defer the rest. */
export const MAX_GENE_INPUT = 1000;

/** @param description States the default and the cap, each once. */
export const limitInput = (fallback: number, description: string, minimum: 0 | 1 = 1) =>
  z.preprocess(readNumber, wholeNumber(minimum).default(fallback)).describe(description);

/** Optional whole-number limit with no static schema default, for tools whose default depends on another input. */
export const optionalLimitInput = (description: string, minimum: 0 | 1 = 1) =>
  z.preprocess(readNumber, wholeNumber(minimum).optional()).describe(description);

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
 * @param hasOffset Whether the tool pages with `next_offset`. Defaults to true.
 * @param field Input parameter name in notices and `limit_too_large`. Defaults to `'limit'`.
 * @param offsetField Input parameter name to pass `next_offset` into when it isn't `'offset'`.
 * @throws {McpError} `limit_too_large` when clamping is off.
 */
export function applyLimit(
  scope: RequestScope,
  tool: string,
  requested: number,
  fallback: number,
  cap: number,
  counted?: string,
  hasOffset = true,
  field = 'limit',
  offsetField?: string,
): number {
  if (requested <= cap) return requested;
  if (requested === fallback) return cap;
  const most = counted ? `${format(cap)} ${counted}` : format(cap);
  if (!getServerConfig().clampLimits) {
    throw validationError(
      `${field} was ${format(requested)}, and this tool returns at most ${most} per call.`,
      { reason: 'limit_too_large', requested, cap },
    );
  }
  scope.ctx.log.info('Lowered a limit to the cap.', { tool, requested, cap });
  clampedLimits.add(1, { tool });
  const asOffset = offsetField ? ` as ${offsetField}` : '';
  const tail = hasOffset ? ` If the answer has a next_offset, pass it${asOffset} to continue.` : '';
  scope.notices.push(
    `${field} was ${format(requested)}; this tool returns at most ${most} per call.${tail}`,
  );
  return cap;
}

/**
 * The resolved genes a tool reads in one call, and the Ensembl IDs deferred
 * past its per-call cap. With `HPA_CLAMP_LIMITS=false`, a list over `cap` fails
 * as `too_many_genes` before any upstream call.
 *
 * @throws {McpError} `too_many_genes` when clamping is off and `genes.length > cap`.
 */
export function applyGeneCap<T extends { readonly gene: { readonly ensemblId: string } }>(
  scope: RequestScope,
  tool: string,
  genes: readonly T[],
  cap: number,
): { readonly read: readonly T[]; readonly deferred: readonly string[] } {
  if (genes.length <= cap) return { read: genes, deferred: [] };
  const requested = genes.length;
  if (!getServerConfig().clampLimits) {
    throw validationError(
      `${format(requested)} genes were given, and this tool reads at most ${format(cap)} per call.`,
      { reason: 'too_many_genes', requested, cap },
    );
  }
  scope.ctx.log.info('Lowered a gene list to the cap.', { tool, requested, cap });
  clampedLimits.add(1, { tool });
  return {
    read: genes.slice(0, cap),
    deferred: genes.slice(cap).map(({ gene }) => gene.ensemblId),
  };
}

/** Sentence for resolved genes deferred past a tool's per-call cap. */
export const describeGeneCapDeferred = (cap: number, extra = ''): string =>
  `This tool reads at most ${format(cap)} genes per call; the first ${format(cap)} were read. Repeat the call with the Ensembl IDs in deferred${extra} for the rest.`;

const format = (count: number) => count.toLocaleString('en-US');

/** `next_offset`, or undefined on the last page. */
export const nextOffset = (offset: number, returned: number, total: number): number | undefined =>
  returned > 0 && offset + returned < total ? offset + returned : undefined;

/** Says how many rows there are when `offset` is past the last one. */
export function noteOffsetPastEnd(
  scope: RequestScope,
  offset: number,
  total: number,
  field = 'offset',
): void {
  if (offset > 0 && offset >= total && total > 0) {
    scope.notices.push(
      `${field} ${format(offset)} is past the end: the total is ${format(total)}.`,
    );
  }
}
