/**
 * @fileoverview Limits on the value a gene has at a place: which ones make sense, and
 * which genes keep within them.
 * @module services/gene-search/value-limits
 */

import { type McpError, validationError } from '@cyanheads/mcp-ts-core/errors';
import type { SearchRow } from '@/services/atlas/types.js';
import { resolvePlace } from '@/services/vocabulary/query-clauses.js';
import { type LimitSource, SOURCES, type StainingLevel } from '@/services/vocabulary/sources.js';
import type { Place, Snapshot } from '@/services/vocabulary/types.js';
import { measureAt, orderOf } from './place-values.js';

/** A limit as the caller wrote it. */
export interface RequestedLimit {
  readonly max?: number | undefined;
  readonly max_level?: StainingLevel | undefined;
  readonly min?: number | undefined;
  readonly min_level?: StainingLevel | undefined;
  readonly name: string;
  readonly source: LimitSource;
}

export interface ValueLimit {
  /** Such as `max 1` or `max_level low`. */
  readonly bounds: string;
  /** Compared with {@link measureAt}. */
  readonly highest?: number;
  readonly lowest?: number;
  readonly place: Place;
}

/** @throws {McpError} `bad_value_limit`, or `unknown_name`. */
export const readLimits = (
  snapshot: Snapshot,
  requested: readonly RequestedLimit[],
): ValueLimit[] =>
  requested.map((limit) => {
    const bounds =
      limit.source === 'tissue_protein_ihc' ? readLevelBounds(limit) : readNumberBounds(limit);
    return { ...bounds, place: resolvePlace(snapshot, limit.source, limit.name) };
  });

type Bounds = Omit<ValueLimit, 'place'>;

function readNumberBounds(limit: RequestedLimit): Bounds {
  const { max, min, source } = limit;
  if (limit.min_level !== undefined || limit.max_level !== undefined) {
    throw badLimit(
      limit,
      `takes min and max in ${SOURCES[source].unit}. min_level and max_level are for tissue_protein_ihc.`,
    );
  }
  return checkBounds(
    limit,
    'min or max',
    { name: 'min', text: min, order: min },
    { name: 'max', text: max, order: max },
  );
}

function readLevelBounds(limit: RequestedLimit): Bounds {
  const { max_level: max, min_level: min } = limit;
  if (limit.min !== undefined || limit.max !== undefined) {
    throw badLimit(
      limit,
      'takes min_level and max_level: not_detected, low, medium, or high. Staining has no numbers, so min and max have no meaning there.',
    );
  }
  return checkBounds(
    limit,
    'min_level or max_level',
    { name: 'min_level', text: min, order: min && orderOf(min) },
    { name: 'max_level', text: max, order: max && orderOf(max) },
  );
}

interface Bound {
  readonly name: string;
  readonly order: number | undefined;
  readonly text: number | string | undefined;
}

function checkBounds(limit: RequestedLimit, accepted: string, low: Bound, high: Bound): Bounds {
  if (low.order === undefined && high.order === undefined) {
    throw badLimit(limit, `has no bound. Give ${accepted}.`);
  }
  if (low.order !== undefined && high.order !== undefined && low.order > high.order) {
    throw badLimit(limit, `has ${low.name} ${low.text} above ${high.name} ${high.text}.`);
  }
  return {
    bounds: [low, high]
      .flatMap(({ name, text }) => (text === undefined ? [] : `${name} ${text}`))
      .join(' and '),
    ...(low.order !== undefined && { lowest: low.order }),
    ...(high.order !== undefined && { highest: high.order }),
  };
}

const badLimit = ({ name, source }: RequestedLimit, problem: string): McpError =>
  validationError(`The value limit on "${name}" in ${source} ${problem}`, {
    reason: 'bad_value_limit',
    source,
    name,
  });

/** How a gene stands to a limit. A gene that wasn't measured there never passes. */
export type LimitOutcome = 'failed' | 'passed' | 'unmeasured';

export function checkLimit(row: SearchRow, { highest, lowest, place }: ValueLimit): LimitOutcome {
  const measured = measureAt(row, place);
  if (measured === undefined) return 'unmeasured';
  const isWithin =
    (lowest === undefined || measured >= lowest) && (highest === undefined || measured <= highest);
  return isWithin ? 'passed' : 'failed';
}
