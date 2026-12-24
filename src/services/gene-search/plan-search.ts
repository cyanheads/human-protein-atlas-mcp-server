/**
 * @fileoverview Turns the filters of a call into a search: names matched, HPA's
 * clauses built, limits checked, and the order settled.
 * @module services/gene-search/plan-search
 */

import { buildClauses } from '@/services/vocabulary/query-clauses.js';
import type {
  Clause,
  SearchFilters,
  Snapshot,
  SurvivalSought,
  TumorChangeSought,
} from '@/services/vocabulary/types.js';
import { given } from '@/utils/given.js';
import { type ClassFilter, readClassFilters } from './class-filters.js';
import { planSort, type Sort, type SortPlan } from './sort-plan.js';
import { describeLooseFits, searchText } from './text-search.js';
import { type RequestedLimit, readLimits, type ValueLimit } from './value-limits.js';

/** HPA takes no more in one search. A longer list is applied to its answer instead. */
const MAX_GENES_IN_CLAUSE = 400;

export interface SearchRequest {
  /** The filters HPA applies itself. */
  readonly filters: Omit<SearchFilters, 'geneIds'>;
  /** What a gene list resolved to. Empty when nothing in it did, undefined without a list. */
  readonly geneIds: readonly string[] | undefined;
  readonly limits: readonly RequestedLimit[] | undefined;
  readonly query: string | undefined;
  readonly sort: Sort | undefined;
}

export interface GeneSearch {
  /** Every filter as it runs, for `applied_filters`. */
  readonly applied: string;
  readonly classFilters: readonly ClassFilter[];
  /** Up to 400 `known` genes are one of them. */
  readonly clauses: readonly Clause[];
  /** Ensembl IDs the `local` filters leave together. Undefined without such a filter. */
  readonly known?: readonly string[];
  readonly limits: readonly ValueLimit[];
  /** Filters applied here: the genes each one leaves, by Ensembl ID. */
  readonly local: readonly LocalFilter[];
  readonly query?: {
    /** From `searchText`. */
    readonly fits: ReadonlyMap<string, number>;
    /** Said when genes are found that only have parts of the name asked for. */
    readonly notice?: string;
    readonly text: string;
  };
  readonly sort: SortPlan;
  /** What `prognostic` looks for. */
  readonly survival?: SurvivalSought;
  /** What `tumor_protein` looks for. */
  readonly tumorProtein?: TumorChangeSought;
}

export interface LocalFilter {
  readonly applied: string;
  readonly filter: 'genes' | 'query';
  readonly genes: { has(ensemblId: string): boolean; keys(): Iterable<string>; size: number };
}

/**
 * @throws {McpError} `unknown_name`, `cancer_not_covered`, `bad_query`, or
 *   `bad_value_limit`.
 */
export function planSearch(snapshot: Snapshot, request: SearchRequest): GeneSearch {
  const { filters, geneIds } = request;
  const query = request.query === undefined ? undefined : planQuery(snapshot, request.query);
  const local: LocalFilter[] = [
    ...(query
      ? [{ filter: 'query', applied: `query "${query.text}"`, genes: query.fits } as const]
      : []),
    ...(geneIds
      ? [
          {
            filter: 'genes',
            // Entries that led to no single gene aren't counted.
            applied: `genes (${geneIds.length.toLocaleString('en-US')} resolved)`,
            genes: new Set(geneIds),
          } as const,
        ]
      : []),
  ];
  const known = genesLeft(local);

  const isSearched = Object.values(filters).some((filter) => filter !== undefined);
  const fits = known !== undefined && known.length > 0 && known.length <= MAX_GENES_IN_CLAUSE;
  const clauses = buildClauses(snapshot, {
    ...filters,
    // HPA's time follows the number of genes it finds, so it is told which ones can count.
    ...(isSearched && fits && { geneIds: known }),
  });
  const classFilters = readClassFilters(clauses, filters);
  const limits = readLimits(snapshot, request.limits ?? []);
  const survival = clauses.find((clause) => clause.survival)?.survival;
  const tumorProtein = clauses.find((clause) => clause.tumorProtein)?.tumorProtein;
  return {
    applied: [
      ...local.map(({ applied }) => applied),
      ...clauses.flatMap(({ applied, filter }) => (filter === 'genes' ? [] : applied)),
      ...limits.map(
        ({ bounds, place }) => `value_limits "${place.name}" ${bounds} (${place.source})`,
      ),
    ].join('; '),
    classFilters,
    clauses,
    ...(known && { known }),
    limits,
    local,
    ...(query && { query }),
    sort: planSort(request.sort, {
      classFilters,
      hasQuery: query !== undefined,
      // A gene is wanted for where it is high, not for how close it comes to a ceiling.
      limitPlace: (limits.find(({ lowest }) => lowest !== undefined) ?? limits[0])?.place,
      survival,
      tumorProtein,
    }),
    ...(survival && { survival }),
    ...(tumorProtein && { tumorProtein }),
  };
}

function planQuery(snapshot: Snapshot, text: string): NonNullable<GeneSearch['query']> {
  const fits = searchText(snapshot, text);
  return { fits, text, ...given({ notice: describeLooseFits(text, fits) }) };
}

/** Genes that meet every local filter. Undefined when there is none, so every gene does. */
function genesLeft([first, ...others]: readonly LocalFilter[]): string[] | undefined {
  return (
    first &&
    Array.from(first.genes.keys()).filter((id) => others.every(({ genes }) => genes.has(id)))
  );
}
