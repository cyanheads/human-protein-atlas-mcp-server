/**
 * @fileoverview What the genes of a search are ordered by.
 * @module services/gene-search/sort-plan
 */

import { numberOf } from '@/services/atlas/column-values.js';
import type { SearchRow } from '@/services/atlas/types.js';
import { lowestSurvivalP, survivalCohorts } from '@/services/cancer/gene-evidence.js';
import { compareNames } from '@/services/expression/ranking.js';
import { classColumnsOf, SOURCES } from '@/services/vocabulary/sources.js';
import type {
  ChangeDirection,
  ColumnId,
  GeneEntry,
  Place,
  SurvivalSought,
  TumorChangeSought,
} from '@/services/vocabulary/types.js';
import type { ClassFilter, ClassList } from './class-filters.js';
import { columnsOfPlace, measureAt } from './place-values.js';

export const SORTS = [
  'value',
  'specificity',
  'survival',
  'tumor_protein',
  'relevance',
  'gene',
] as const;
export type Sort = (typeof SORTS)[number];

interface SortText {
  /** Said when the sort asked for had nothing to act on. */
  readonly notice?: string;
  /** The order in effect, for `sorted_by`. */
  readonly sortedBy: string;
}

export type SortPlan = SortText &
  (
    | { readonly by: 'gene' | 'relevance' }
    /** Its numbers are in a data file, not in HPA's search, so it is applied to the genes found. */
    | { readonly by: 'tumor_protein' }
    | {
        readonly by: 'number';
        /** Whose score it is, so that the answer can show it. Absent for a value. */
        readonly classList?: ClassList;
        readonly columns: readonly ColumnId[];
        /** Highest first. Undefined for a gene without a number, which comes last. */
        read(row: SearchRow): number | undefined;
      }
  );

export interface SortContext {
  readonly classFilters: readonly ClassFilter[];
  readonly hasQuery: boolean;
  /** The place of the first value limit with a lower bound, else of the first one. */
  readonly limitPlace: Place | undefined;
  /** What a filter on survival looks for. */
  readonly survival: SurvivalSought | undefined;
  /** What a filter on protein in tumor against normal tissue looks for. */
  readonly tumorProtein: TumorChangeSought | undefined;
}

/** @param asked Undefined to choose by what was filtered on. */
export function planSort(asked: Sort | undefined, context: SortContext): SortPlan {
  const { classFilters, hasQuery, limitPlace, survival, tumorProtein } = context;
  const place = classFilters.find(({ clause }) => clause.place)?.clause.place ?? limitPlace;
  switch (asked) {
    case 'gene':
      return BY_GENE;
    case 'relevance':
      return hasQuery
        ? BY_RELEVANCE
        : { ...BY_GENE, notice: 'sort relevance needs query, so genes are sorted by symbol.' };
    case 'specificity':
      return bySpecificity(classListOf(context));
    case 'value':
      return place ? byValue(place) : { ...BY_GENE, notice: describeNoValue(classFilters) };
    case 'survival':
      return survival
        ? bySurvival(survival)
        : { ...BY_GENE, notice: 'sort survival needs prognostic, so genes are sorted by symbol.' };
    case 'tumor_protein':
      return tumorProtein
        ? byTumorProtein(tumorProtein)
        : {
            ...BY_GENE,
            notice:
              'sort tumor_protein needs the tumor_protein filter, so genes are sorted by symbol.',
          };
    case undefined:
      if (place) return byValue(place);
      if (hasQuery) return BY_RELEVANCE;
      if (survival) return bySurvival(survival);
      if (tumorProtein) return byTumorProtein(tumorProtein);
      return classFilters.length > 0
        ? { ...BY_GENE, notice: describeNoValue(classFilters) }
        : BY_GENE;
  }
}

export const BY_GENE = { by: 'gene', sortedBy: 'gene symbol, A to Z' } as const satisfies SortPlan;
const BY_RELEVANCE = {
  by: 'relevance',
  sortedBy: 'relevance to query, best first, then gene symbol',
} as const satisfies SortPlan;

function byValue(place: Place): SortPlan {
  const measure = place.source === 'tissue_protein_ihc' ? 'level' : 'value';
  return {
    by: 'number',
    columns: columnsOfPlace(place),
    read: (row) => measureAt(row, place),
    sortedBy: `${place.source} ${measure} in ${place.name}, highest first; genes without one last, then gene symbol`,
  };
}

function bySurvival(survival: SurvivalSought): SortPlan {
  return {
    by: 'number',
    columns: survivalCohorts(survival.cancers).map(({ column }) => column),
    read: (row) => {
      const p = lowestSurvivalP(row, survival);
      return p === undefined ? undefined : -p;
    },
    sortedBy:
      'log-rank p of the survival results that match prognostic, lowest first, then gene symbol',
  };
}

/** Which change comes first, by the direction asked for. */
const LARGEST_CHANGE: Readonly<Record<ChangeDirection, string>> = {
  any: 'largest first, up or down',
  down: 'largest fall first',
  up: 'largest rise first',
};

const byTumorProtein = ({ direction }: TumorChangeSought): SortPlan => ({
  by: 'tumor_protein',
  sortedBy: `log2 fold change of the results that match tumor_protein, ${LARGEST_CHANGE[direction]}; genes without one last, then gene symbol`,
});

/** The class list whose score counts: that of the first place, else the one of tissues. */
function classListOf({ classFilters, limitPlace }: SortContext): ClassList {
  const [filter] = classFilters;
  if (filter) return filter;
  const source = limitPlace?.source;
  return {
    source: source === undefined || source === 'tissue_protein_ihc' ? 'tissue_rna' : source,
    amongNeurons: false,
  };
}

function bySpecificity(classList: ClassList): SortPlan {
  const { amongNeurons, source } = classList;
  const { score } = classColumnsOf(source, amongNeurons);
  return {
    by: 'number',
    classList,
    columns: [score],
    read: (row) => numberOf(row.get(score)),
    sortedBy: `${source} specificity score${amongNeurons ? ' among neurons' : ''}, highest first; genes without one last, then gene symbol`,
  };
}

function describeNoValue([filter]: readonly ClassFilter[]): string {
  return filter
    ? `${filter.source} has classes and no values, so genes are sorted by symbol. To rank them by the ${SOURCES[filter.source].title} specificity score, pass sort specificity.`
    : 'sort value needs a place in elevated_in or value_limits, so genes are sorted by symbol.';
}

/** Highest number first, genes without one last, ties by symbol. */
export function orderGenes(
  genes: readonly GeneEntry[],
  numberFor: (gene: GeneEntry) => number | undefined,
): GeneEntry[] {
  return genes
    .map((gene) => ({ gene, number: numberFor(gene) ?? Number.NEGATIVE_INFINITY }))
    .sort(
      (one, other) =>
        compareNumbers(other.number, one.number) ||
        compareNames(one.gene.symbol, other.gene.symbol) ||
        compareNames(one.gene.ensemblId, other.gene.ensemblId),
    )
    .map(({ gene }) => gene);
}

/** Two infinities differ by NaN. */
const compareNumbers = (one: number, other: number): number =>
  one === other ? 0 : one < other ? -1 : 1;
