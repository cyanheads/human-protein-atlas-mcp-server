/**
 * @fileoverview Cuts one page of the genes a search found. The fold changes behind
 * `tumor_protein` are in a data file: they are read here, and put the genes in order. A
 * search stands without them while the file is loading or can't be loaded.
 * @module mcp-server/tools/search/page-genes
 */

import { setImmediate as nextTurn } from 'node:timers/promises';
import {
  type PartFailure,
  settleDetails,
  whenToAskAgain,
} from '@/mcp-server/shared/settle-parts.js';
import { startBudget } from '@/services/atlas/call-budget.js';
import {
  largestTumorChange,
  readTumorChanges,
  type TumorChange,
} from '@/services/cancer/gene-evidence.js';
import type { GeneSearch } from '@/services/gene-search/plan-search.js';
import { BY_GENE, orderGenes } from '@/services/gene-search/sort-plan.js';
import { useFile } from '@/services/index/index-store.js';
import type { GeneEntry, RequestScope, TumorChangeSought } from '@/services/vocabulary/types.js';

/** Kept back from the wait for the file: the genes are found, and their rows have to be read. */
const TIME_TO_ANSWER_MS = 15_000;
/** Reading thousands of genes in one go would hold up every other call. */
const GENES_PER_TURN = 500;

export type ChangesByGene = ReadonlyMap<string, readonly TumorChange[]>;

export interface GenePage {
  /** By Ensembl ID. Undefined without `tumor_protein`, or when its file couldn't be read. */
  readonly changes?: ChangesByGene;
  readonly genes: readonly GeneEntry[];
  /** What the rows lack, and when to ask again. */
  readonly notice?: string;
  /** The order the genes are really in. */
  readonly sortedBy: string;
}

/** @param found Every match, from `findGenes`. */
export async function pageGenes(
  scope: RequestScope,
  { sort, tumorProtein }: GeneSearch,
  found: readonly GeneEntry[],
  { limit, offset }: { limit: number; offset: number },
): Promise<GenePage> {
  const cut = (genes: readonly GeneEntry[]) => genes.slice(offset, offset + limit);
  const genes = cut(found);
  if (!tumorProtein || genes.length === 0) return { genes, sortedBy: sort.sortedBy };

  const isRanked = sort.by === 'tumor_protein';
  const { done, failed } = await settleDetails(scope, ['cancer_cptac'], () =>
    readChanges(scope, tumorProtein, isRanked ? found : genes),
  );
  const changes = done.get('cancer_cptac');
  if (!changes) {
    return {
      genes,
      notice: describeWithoutChanges(failed, isRanked),
      sortedBy: isRanked ? BY_GENE.sortedBy : sort.sortedBy,
    };
  }
  if (!isRanked) return { changes, genes, sortedBy: sort.sortedBy };
  const ranked = orderGenes(found, ({ ensemblId }) =>
    largestTumorChange(changes.get(ensemblId) ?? [], tumorProtein.direction),
  );
  return { changes, genes: cut(ranked), sortedBy: sort.sortedBy };
}

/** @throws {McpError} `data_loading` or `data_load_failed`. */
async function readChanges(
  scope: RequestScope,
  { cancers }: TumorChangeSought,
  genes: readonly GeneEntry[],
): Promise<ChangesByGene> {
  using budget = startBudget(
    scope.budget.signal,
    Math.max(0, scope.budget.remainingMs() - TIME_TO_ANSWER_MS),
  );
  const file = await useFile({ ...scope, budget }, 'cancer_cptac');
  const changes = new Map<string, readonly TumorChange[]>();
  for (const [index, { ensemblId }] of genes.entries()) {
    if (index > 0 && index % GENES_PER_TURN === 0) await nextTurn();
    changes.set(ensemblId, readTumorChanges(file.changes(ensemblId), cancers).results);
  }
  return changes;
}

function describeWithoutChanges(failed: readonly PartFailure<string>[], isRanked: boolean): string {
  const isLoading = failed.some(({ reason }) => reason === 'data_loading');
  const cause = `HPA's file of tumor protein changes ${isLoading ? 'is still loading' : 'could not be loaded'}`;
  const again = `Repeat the call ${whenToAskAgain(failed.map(({ retryAfter }) => retryAfter))}`;
  return isRanked
    ? `${cause}, so these rows lack tumor_protein and are sorted by gene symbol, not by the largest change. ${again} for that order. Pages in different orders do not fit together: compare sorted_by.`
    : `${cause}, so these rows lack tumor_protein. ${again} to get it.`;
}
