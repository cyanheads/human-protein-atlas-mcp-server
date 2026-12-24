/**
 * @fileoverview Finds the genes that meet every filter of a search, in order. HPA
 * applies its own clauses. The text query, the gene list, and the value limits are
 * applied here, to the one answer it sends.
 * @module services/gene-search/find-genes
 */

import { readGenes, searchGenes } from '@/services/atlas/search-api.js';
import type { SearchRow } from '@/services/atlas/types.js';
import type { ColumnId, GeneEntry, RequestScope } from '@/services/vocabulary/types.js';
import { columnsOfPlace } from './place-values.js';
import type { GeneSearch } from './plan-search.js';
import { orderGenes } from './sort-plan.js';
import { checkLimit } from './value-limits.js';

/**
 * Up to this many known genes are read by ID, 400 to a request, one request a second.
 * More are quicker read with every other gene, which takes about 15 seconds.
 */
const MAX_GENES_BY_ID = 2000;

/** A gene that met every filter but the value limits. */
export interface Candidate {
  readonly gene: GeneEntry;
  readonly row: SearchRow;
}

export interface FoundGenes {
  /** What the value limits were applied to. Empty without limits. */
  readonly candidates: readonly Candidate[];
  /** Genes that match HPA's clauses together, before anything is applied here. Undefined without clauses. */
  readonly clauseMatches?: number;
  /** Ensembl IDs that were asked for and that HPA no longer holds. */
  readonly dropped: ReadonlySet<string>;
  /** Every match, in order. By symbol when the order is one of `tumor_protein`. */
  readonly genes: readonly GeneEntry[];
  /** Candidates that HPA didn't measure at a place with a limit. */
  readonly unmeasured: number;
}

const NOTHING: FoundGenes = { candidates: [], dropped: new Set(), genes: [], unmeasured: 0 };

export async function findGenes(scope: RequestScope, search: GeneSearch): Promise<FoundGenes> {
  const { clauses, known, limits, query, sort } = search;
  const { genes: held } = scope.snapshot;
  if (known?.length === 0) return NOTHING;

  const columns = [
    ...new Set([
      ...(sort.by === 'number' ? sort.columns : []),
      ...limits.flatMap(({ place }) => columnsOfPlace(place)),
    ]),
  ];
  const answer =
    clauses.length > 0 || columns.length > 0 ? await readRows(scope, search, columns) : undefined;
  const ids = known ?? [...(answer?.rows ?? held).keys()];
  const matches = ids.flatMap((id) => {
    const gene = held.get(id);
    return gene && (!answer || answer.rows.has(id)) ? gene : [];
  });

  const rowOf = ({ ensemblId }: GeneEntry): SearchRow => {
    const row = answer?.rows.get(ensemblId);
    if (!row) throw new Error(`No row was read for ${ensemblId}.`);
    return row;
  };
  const candidates = limits.length > 0 ? matches.map((gene) => ({ gene, row: rowOf(gene) })) : [];
  const { passed, unmeasured } = applyLimits(search, candidates);
  return {
    candidates,
    ...(clauses.length > 0 && answer && { clauseMatches: answer.rows.size }),
    dropped: answer?.dropped ?? NOTHING.dropped,
    genes: orderGenes(limits.length > 0 ? passed : matches, (gene) => {
      if (sort.by === 'number') return sort.read(rowOf(gene));
      const rank = sort.by === 'relevance' ? query?.fits.get(gene.ensemblId) : undefined;
      return rank === undefined ? undefined : -rank;
    }),
    unmeasured,
  };
}

interface Answer {
  readonly dropped: ReadonlySet<string>;
  readonly rows: ReadonlyMap<string, SearchRow>;
}

/** One search, whatever is filtered: reading every gene twice would take most of a call's time. */
async function readRows(
  scope: RequestScope,
  { clauses, known }: GeneSearch,
  columns: readonly ColumnId[],
): Promise<Answer> {
  if (clauses.length === 0 && known && known.length <= MAX_GENES_BY_ID) {
    const rows = await readGenes(scope, known, columns);
    return { rows, dropped: new Set(known.filter((id) => !rows.has(id))) };
  }
  const found = await searchGenes(scope, clauses, columns);
  await reportUnknown(scope, found);
  return { rows: new Map(found.map((row) => [row.ensemblId, row])), dropped: NOTHING.dropped };
}

/** Genes that the snapshot lacks come from a newer release, or can't be named. */
async function reportUnknown(scope: RequestScope, rows: readonly SearchRow[]): Promise<void> {
  const { genes, release } = scope.snapshot;
  const unknown = rows.filter(({ ensemblId }) => !genes.has(ensemblId)).length;
  if (unknown === 0) return;
  await scope.confirmRelease();
  scope.ctx.log.warning('A search returned genes that the snapshot lacks.', { unknown });
  scope.notices.push(
    `HPA's answer holds genes that are not in the gene list of release ${release.version} (${unknown.toLocaleString('en-US')}). They are left out.`,
  );
}

function applyLimits(
  { limits }: GeneSearch,
  candidates: readonly Candidate[],
): { passed: GeneEntry[]; unmeasured: number } {
  const passed: GeneEntry[] = [];
  let unmeasured = 0;
  for (const { gene, row } of candidates) {
    const outcomes = limits.map((limit) => checkLimit(row, limit));
    if (outcomes.includes('unmeasured')) unmeasured++;
    else if (!outcomes.includes('failed')) passed.push(gene);
  }
  return { passed, unmeasured };
}
