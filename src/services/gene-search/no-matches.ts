/**
 * @fileoverview Why a search found nothing: what each filter matches alone, or how
 * close the genes came to a value limit.
 * @module services/gene-search/no-matches
 */

import { type CallBudget, startBudget } from '@/services/atlas/call-budget.js';
import { reasonOf } from '@/services/atlas/failures.js';
import { countMatches } from '@/services/atlas/search-api.js';
import { compareNames } from '@/services/expression/ranking.js';
import { splitWords } from '@/services/vocabulary/fold.js';
import {
  describeDependentOptionsRelease,
  describeMultiplexRelease,
} from '@/services/vocabulary/query-clauses.js';
import type { ClassLevel, Clause, RequestScope } from '@/services/vocabulary/types.js';
import { everyOne } from '@/utils/word-lists.js';
import type { Candidate, FoundGenes } from './find-genes.js';
import { describeMeasured, measureAt } from './place-values.js';
import type { GeneSearch } from './plan-search.js';
import { checkLimit, type ValueLimit } from './value-limits.js';

const MAX_COUNT_REQUESTS = 6;
/** Counting begins, and goes on, only while the call has this much time left. */
const TIME_TO_COUNT_MS = 15_000;
/** Kept out of the counts' reach: the answer is already known, and has to be sent. */
const TIME_TO_ANSWER_MS = 5000;

export interface FilterCount {
  readonly count: number;
  /** The filter as it ran. */
  readonly filter: string;
}

export interface NoMatches {
  readonly filterCounts: readonly FilterCount[];
  readonly notices: readonly string[];
}

export async function explainNoMatches(
  scope: RequestScope,
  search: GeneSearch,
  found: FoundGenes,
): Promise<NoMatches> {
  const { limits, local, query } = search;
  if (local.some(({ genes }) => genes.size === 0)) {
    return {
      filterCounts: [],
      notices: [
        ...(query?.fits.size === 0 ? [describeQueryMiss(query.text)] : []),
        ...(local.some(({ filter, genes }) => filter === 'genes' && genes.size === 0)
          ? ['No entry in genes leads to one gene, so nothing matches.']
          : []),
      ],
    };
  }
  if (found.candidates.length > 0) {
    const isLimitedAlone = local.length === 0 && search.clauses.length === 0;
    return {
      filterCounts: [],
      notices: [describeFailedLimits(limits, found.candidates, isLimitedAlone)],
    };
  }
  const counted = await countFilters(scope, search, found);
  const releases = [
    ...(search.clauses.some(({ filter }) => filter === 'stained_cell_type')
      ? [describeMultiplexRelease(scope.snapshot)]
      : []),
    ...(search.clauses.some(({ usesBundledOptions }) => usesBundledOptions)
      ? [describeDependentOptionsRelease(scope.snapshot)]
      : []),
  ].filter((note): note is string => note !== undefined);
  return {
    filterCounts: counted.flatMap(({ applied, count }) =>
      count === undefined ? [] : { filter: applied, count },
    ),
    notices: [...describeCounts(counted, search), ...releases],
  };
}

const describeQueryMiss = (text: string): string =>
  `No symbol, synonym, or description matches. If you know the gene symbol, an Ensembl ID, or a UniProt accession, pass it in genes.${splitWords(text).length > 1 ? ' Every word of query has to match, so try fewer words.' : ''}`;

// ── Counts ──────────────────────────────────────────────────────────────

interface Counted {
  readonly applied: string;
  /** Absent for a filter that is applied here. */
  readonly clause?: Clause;
  /** Undefined when there was no time to count, or HPA didn't answer. */
  readonly count?: number;
  readonly filter: string;
}

/** What each filter matches alone. */
async function countFilters(
  scope: RequestScope,
  { clauses, local }: GeneSearch,
  { clauseMatches }: FoundGenes,
): Promise<Counted[]> {
  const others = clauses.filter(({ filter }) => filter !== 'genes');
  const counts =
    clauses.length === 1 && clauseMatches !== undefined
      ? new Map(clauses.map((clause) => [clause, clauseMatches]))
      : await countClauses(scope, others);
  return [
    ...local.map(({ applied, filter, genes }) => ({ applied, filter, count: genes.size })),
    ...others.map((clause) => {
      const count = counts.get(clause);
      const { applied, filter } = clause;
      return { applied, clause, filter, ...(count !== undefined && { count }) };
    }),
  ];
}

async function countClauses(
  scope: RequestScope,
  clauses: readonly Clause[],
): Promise<Map<Clause, number>> {
  const counts = new Map<Clause, number>();
  const hasTime = () => scope.budget.remainingMs() >= TIME_TO_COUNT_MS;
  if (!hasTime()) return counts;
  using budget: CallBudget = startBudget(
    scope.budget.signal,
    scope.budget.remainingMs() - TIME_TO_ANSWER_MS,
  );
  for (const clause of clauses.slice(0, MAX_COUNT_REQUESTS)) {
    if (!hasTime()) break;
    const [outcome] = await Promise.allSettled([countMatches({ ...scope, budget }, clause)]);
    scope.ctx.signal.throwIfAborted();
    if (outcome.status === 'fulfilled') {
      counts.set(clause, outcome.value);
      continue;
    }
    const reason = reasonOf(outcome.reason);
    if (typeof reason !== 'string') throw outcome.reason;
    // The answer stands without its counts, and the next one would likely fail too.
    scope.ctx.log.warning('A filter could not be counted.', { reason });
    break;
  }
  return counts;
}

const NARROW_LEVELS: ReadonlySet<ClassLevel> = new Set(['enriched', 'group_enriched', 'enhanced']);

const genesIn = (count: number): string =>
  `${count.toLocaleString('en-US')} ${count === 1 ? 'gene' : 'genes'}`;

function describeCounts(counted: readonly Counted[], { classFilters }: GeneSearch): string[] {
  const isNarrow = ({ clause }: Counted) =>
    classFilters.some((filter) => filter.clause === clause && NARROW_LEVELS.has(filter.level));
  const empty = counted.filter(({ count }) => count === 0);
  if (empty.length > 0) {
    return empty.map(
      (filter) =>
        `No gene matches ${filter.applied} at all. ${isNarrow(filter) ? 'Repeat with level any.' : 'Drop it.'}`,
    );
  }
  // One filter that matches genes, all of which HPA has dropped since. They are under not_found.
  if (counted.length < 2) return [];
  const widen = counted.some(isNarrow) ? ['Repeat with level any.'] : [];
  if (counted.some(({ count }) => count === undefined)) {
    return [
      'No gene matches all of these filters together. Relax one and repeat the call.',
      ...widen,
    ];
  }
  const isShared = (name: string) => counted.filter(({ filter }) => filter === name).length > 1;
  const shares = counted.map(({ applied, count = 0, filter }, index) => {
    const number = index === 0 ? genesIn(count) : count.toLocaleString('en-US');
    return `${number} ${count === 1 ? 'matches' : 'match'} ${isShared(filter) ? applied : filter}`;
  });
  const together = counted.length === 2 ? 'both' : `all ${counted.length}`;
  return [
    `${everyOne.format(shares)}, but none match ${together}. Relax the smallest filter first.`,
    ...widen,
  ];
}

// ── Value limits ────────────────────────────────────────────────────────

/** @param isLimitedAlone There is no other filter, so the genes are all of HPA's. */
function describeFailedLimits(
  limits: readonly ValueLimit[],
  candidates: readonly Candidate[],
  isLimitedAlone: boolean,
): string {
  const outcomes = candidates.map(({ row }) => limits.map((limit) => checkLimit(row, limit)));
  const measured = candidates.filter((_, index) => !outcomes[index]?.includes('unmeasured'));
  const subject = isLimitedAlone
    ? `HPA holds ${genesIn(candidates.length)}`
    : `${genesIn(candidates.length)} passed the other filters`;
  const nameOf = ({ bounds, place }: ValueLimit) =>
    `${place.name} ${bounds}${limits.length > 1 ? ` (${place.source})` : ''}`;
  if (measured.length === 0) {
    return `${subject}, and HPA measured none of them ${limits.length > 1 ? 'at every place with a limit' : `in ${limits[0]?.place.name}`}.`;
  }
  const failures = limits.map((limit) => ({
    limit,
    count: measured.filter(({ row }) => checkLimit(row, limit) === 'failed').length,
  }));
  const barrier = failures.find(({ count }) => count === measured.length);
  if (!barrier) {
    const each = failures.map(
      ({ count, limit }) => `${count.toLocaleString('en-US')} failed ${nameOf(limit)}`,
    );
    return `${subject}, and none met every limit: ${everyOne.format(each)}.`;
  }
  const who =
    measured.length === candidates.length
      ? 'every one'
      : `all ${measured.length.toLocaleString('en-US')} that were measured`;
  return `${subject}; ${who} failed ${nameOf(barrier.limit)}. ${describeClosest(barrier.limit, measured)}`;
}

/** The gene that missed a limit by the least. */
function describeClosest(
  { highest, lowest, place }: ValueLimit,
  failed: readonly Candidate[],
): string {
  const missedBy = (measured: number) =>
    Math.max(
      (lowest ?? Number.NEGATIVE_INFINITY) - measured,
      measured - (highest ?? Number.POSITIVE_INFINITY),
    );
  const [closest] = failed
    .flatMap(({ gene, row }) => {
      const measured = measureAt(row, place);
      return measured === undefined ? [] : { measured, symbol: gene.symbol };
    })
    .sort(
      (one, other) =>
        missedBy(one.measured) - missedBy(other.measured) || compareNames(one.symbol, other.symbol),
    );
  if (!closest) return '';
  const which = lowest === undefined ? 'lowest' : highest === undefined ? 'highest' : 'nearest';
  return `The ${which} was ${describeMeasured(place, closest.measured)} (${closest.symbol}).`;
}
