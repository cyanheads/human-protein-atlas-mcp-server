/**
 * @fileoverview Sentences about the sections an answer lacks.
 * @module mcp-server/tools/gene/gene-notices
 */

import { whenToAskAgain } from '@/mcp-server/shared/settle-parts.js';
import type { GeneEntry } from '@/services/vocabulary/types.js';
import { everyOne } from '@/utils/word-lists.js';
import type { SectionFailure } from './gene-output.js';
import { MAX_GENES_WITH_SECTIONS } from './read-genes.js';

/** Asking again gives the same. */
const LASTING: ReadonlySet<string> = new Set(['gene_not_found', 'upstream_changed']);

export const describeDeferred = (deferred: readonly GeneEntry[]): string[] =>
  deferred.length > 0
    ? [
        `Sections are read for at most ${MAX_GENES_WITH_SECTIONS} genes per call. Repeat the call with the Ensembl IDs in deferred for the rest.`,
      ]
    : [];

/** One sentence for the genes that lack the same sections for the same reason. */
export function describeMissing(
  failures: readonly SectionFailure[],
  genes: readonly GeneEntry[],
): string[] {
  const byGene = Map.groupBy(failures, ({ ensembl_id, reason }) => `${ensembl_id} ${reason}`);
  const alike = Map.groupBy(byGene.values(), (missing) =>
    missing.map(({ reason, section }) => `${reason} ${section}`).join(),
  );
  return Array.from(alike.values(), (group) => {
    const all = group.flat();
    const ids = new Set(all.map(({ ensembl_id }) => ensembl_id));
    const symbols = genes.flatMap(({ ensemblId, symbol }) => (ids.has(ensemblId) ? symbol : []));
    const what = everyOne.format(new Set(all.map(({ section }) => section)));
    const lacks = `This answer lacks ${what} for ${everyOne.format(symbols)}`;
    if (all.some(({ reason }) => LASTING.has(reason))) {
      return `${lacks}, and asking again gives the same: see reason.`;
    }
    const when = whenToAskAgain(all.map(({ retry_after }) => retry_after));
    return `${lacks}, which could not be read. Ask again ${when} with the same sections.`;
  });
}
