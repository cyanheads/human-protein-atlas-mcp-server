/**
 * @fileoverview Sentences about the sections an answer lacks.
 * @module mcp-server/tools/gene/gene-notices
 */

import { describeGeneCapDeferred } from '@/mcp-server/shared/limits.js';
import { whenToAskAgain } from '@/mcp-server/shared/settle-parts.js';
import type { GeneEntry } from '@/services/vocabulary/types.js';
import { everyOne } from '@/utils/word-lists.js';
import type { GeneProfile, SectionFailure } from './gene-output.js';
import { MAX_GENES_WITH_SECTIONS } from './read-genes.js';

/** Asking again gives the same. */
const LASTING: ReadonlySet<string> = new Set(['gene_not_found', 'upstream_changed']);

const format = (count: number) => count.toLocaleString('en-US');

export function describeIgnoredPartnerPaging(
  partnerLimit: number,
  defaultPartnerLimit: number,
  partnerOffset: number,
): string[] {
  const names = [
    ...(partnerLimit !== defaultPartnerLimit ? ['partner_limit'] : []),
    ...(partnerOffset > 0 ? ['partner_offset'] : []),
  ];
  if (names.length === 0) return [];
  return names.length === 1
    ? [`${names[0]} needs interactions in sections, so it was not applied.`]
    : [`${names.join(' and ')} need interactions in sections, so they were not applied.`];
}

/** Names each gene whose consensus partners were cut, with its total, next offset, and search clause. */
export function describeTruncatedPartners(genes: readonly GeneProfile[]): string[] {
  const cut = genes.flatMap((gene) =>
    gene.interactions?.next_offset !== undefined
      ? [{ gene, total: gene.interactions.total, next: gene.interactions.next_offset }]
      : [],
  );
  const [first] = cut;
  if (!first) return [];
  if (cut.length === 1) {
    return [
      `More consensus partners remain for ${first.gene.symbol} (${format(first.total)} total). Pass partner_offset ${first.next} to continue, or pass interaction:${first.gene.ensembl_id} as advanced_query to hpa_search_genes.`,
    ];
  }
  const listed = everyOne.format(
    cut.map(
      ({ gene, total }) =>
        `${gene.symbol} (${format(total)} total, interaction:${gene.ensembl_id})`,
    ),
  );
  return [
    `More consensus partners remain for ${listed}. Pass partner_offset ${first.next} to continue, or pass an interaction clause above as advanced_query to hpa_search_genes.`,
  ];
}

export function describeDeferred(
  sectionDeferredCount: number,
  unreadDeferredCount: number,
  maxGenes: number,
): string[] {
  if (sectionDeferredCount === 0 && unreadDeferredCount === 0) return [];
  if (unreadDeferredCount === 0) {
    return [
      `Sections are read for at most ${MAX_GENES_WITH_SECTIONS} genes per call. Repeat the call with the Ensembl IDs in deferred for the rest.`,
    ];
  }
  if (sectionDeferredCount === 0) return [describeGeneCapDeferred(maxGenes)];
  return [
    `This tool reads at most ${maxGenes} genes per call and sections for at most ${MAX_GENES_WITH_SECTIONS}; the first ${maxGenes} profiles were read with sections for the first ${MAX_GENES_WITH_SECTIONS}. Repeat the call with the Ensembl IDs in deferred for the remaining sections and unread genes.`,
  ];
}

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
