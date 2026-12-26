/**
 * @fileoverview Profiles genes: what each is, how HPA classifies it, and the evidence
 * behind that.
 * @module mcp-server/tools/definitions/get-gene.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import type { CreditKey } from '@/mcp-server/shared/credits.js';
import { baseEnrichment, baseTrailer, finishAnswer } from '@/mcp-server/shared/enrichment.js';
import {
  applyGeneCap,
  applyLimit,
  limitInput,
  MAX_GENE_INPUT,
  noteOffsetPastEnd,
  offsetInput,
} from '@/mcp-server/shared/limits.js';
import { geneListInput, optionalChoiceList, unresolvedGenes } from '@/mcp-server/shared/schemas.js';
import {
  describeDeferred,
  describeIgnoredPartnerPaging,
  describeMissing,
  describeTruncatedPartners,
} from '@/mcp-server/tools/gene/gene-notices.js';
import {
  GENE_SECTIONS,
  type GeneProfile,
  geneOutput,
} from '@/mcp-server/tools/gene/gene-output.js';
import { describeProfile } from '@/mcp-server/tools/gene/gene-profile.js';
import { describePartners, describeRecord } from '@/mcp-server/tools/gene/gene-sections.js';
import { renderGenes } from '@/mcp-server/tools/gene/gene-text.js';
import {
  isRecordSection,
  MAX_GENES_WITH_SECTIONS,
  readGeneParts,
} from '@/mcp-server/tools/gene/read-genes.js';
import {
  describeUnresolved,
  dropGenes,
  resolveGenes,
} from '@/services/vocabulary/gene-resolver.js';
import { withRelease } from '@/services/vocabulary/release.js';

const TOOL_NAME = 'hpa_get_gene';
const MAX_GENES = 20;
const DEFAULT_PARTNER_LIMIT = 25;
const MAX_PARTNER_LIMIT = 1000;

export const getGeneTool = tool(TOOL_NAME, {
  title: 'Get gene',
  description:
    'Profile human genes (up to 20 per call; extra genes are listed in deferred): what each one is, its protein classes, how the Human Protein Atlas classifies its expression in every resource, where the protein sits in the cell, its published level in blood, and how reliable the antibody evidence is. Optional sections add antibody validation, staining summaries, isoforms, orthologs, and interaction partners. For values in each tissue or cell type, use hpa_get_expression.',
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: true },
  input: z.object({
    genes: geneListInput(
      MAX_GENE_INPUT,
      'Symbol, synonym, Ensembl gene ID, or UniProt accession. Up to 20 resolved genes are read per call; the rest are listed in deferred. For a protein name from a paper, pass the symbol: CDH1 for E-cadherin.',
    ),
    sections: optionalChoiceList(
      GENE_SECTIONS,
      "More to read for each gene. staining and subcellular: HPA's summaries and what they rest on. antibodies: each one's validation, stained cell lines, and other targets. isoforms: transcripts with their tissue class. orthologs: counterparts in other species. interactions: protein partners (default 25 per gene; page with partner_limit and partner_offset). The first five genes get sections; the rest are listed in deferred.",
    ),
    partner_limit: limitInput(
      DEFAULT_PARTNER_LIMIT,
      'Consensus interaction partners per gene when sections includes interactions, most datasets first then by symbol. Default 25; a larger value returns at most 1,000 and says so.',
    ),
    partner_offset: offsetInput(
      'Consensus interaction partners to skip per gene when sections includes interactions. Pass interactions.next_offset from the last response, with every other input unchanged.',
    ),
  }),
  output: geneOutput,
  enrichment: baseEnrichment,
  enrichmentTrailer: baseTrailer,
  errors: [
    {
      reason: 'too_many_genes',
      code: JsonRpcErrorCode.ValidationError,
      when: 'More than 20 resolved genes were given and clamping is off.',
      recovery: 'Split genes into batches of at most 20 per call and repeat.',
      thrownBy: 'service',
    },
    {
      reason: 'limit_too_large',
      code: JsonRpcErrorCode.ValidationError,
      when: 'partner_limit is over 1,000 and clamping is off.',
      recovery:
        'Repeat the call with partner_limit at or below 1,000, then continue with partner_offset.',
      thrownBy: 'service',
    },
    {
      reason: 'upstream_unavailable',
      code: JsonRpcErrorCode.ServiceUnavailable,
      when: 'HPA failed, dropped the connection, or sent a page or a cut-off body instead of data, three times.',
      retryable: true,
      recovery:
        'Wait a minute and repeat this same call. If it fails again, tell the user that the Human Protein Atlas is not answering.',
      thrownBy: 'service',
    },
    {
      reason: 'upstream_busy',
      code: JsonRpcErrorCode.RateLimited,
      when: 'HPA answered 429, or the wait for a request slot exceeds the time left.',
      retryable: true,
      recovery:
        'Wait the seconds in retryAfter, then repeat this same call, with fewer genes or sections if it happens again.',
      thrownBy: 'service',
    },
    {
      reason: 'deadline_exceeded',
      code: JsonRpcErrorCode.Timeout,
      when: 'The call used its 50 seconds.',
      retryable: true,
      recovery:
        'Repeat this same call. Parts already read are kept, so it continues from there; ask for fewer genes or sections if it happens again.',
      thrownBy: 'service',
    },
    {
      reason: 'upstream_changed',
      code: JsonRpcErrorCode.SerializationError,
      when: 'HPA no longer returns this data in the expected form.',
      recovery:
        'Tell the user to check for a newer version of this server. hpa_list_reference with topic data_status shows the release in use.',
      thrownBy: 'service',
    },
  ],

  handler: (input, ctx) =>
    withRelease(ctx, async (scope) => {
      const { notices, snapshot } = scope;
      const sections = input.sections ?? [];
      const wantsInteractions = sections.includes('interactions');
      const partnerOffset = input.partner_offset;
      const asked = resolveGenes(snapshot, input.genes, { max: MAX_GENE_INPUT });
      const { read: capped, deferred: unreadDeferred } = applyGeneCap(
        scope,
        TOOL_NAME,
        asked.genes,
        MAX_GENES,
      );
      const partnerLimit = wantsInteractions
        ? applyLimit(
            scope,
            TOOL_NAME,
            input.partner_limit,
            DEFAULT_PARTNER_LIMIT,
            MAX_PARTNER_LIMIT,
            'partners per gene',
            true,
            'partner_limit',
            'partner_offset',
          )
        : DEFAULT_PARTNER_LIMIT;
      const entries = capped.map(({ gene }) => gene);
      const detailed = sections.length > 0 ? entries.slice(0, MAX_GENES_WITH_SECTIONS) : [];

      const { failures, partners, records, rows } = await readGeneParts(
        scope,
        entries,
        detailed,
        sections,
      );
      const resolution = dropGenes(
        { ...asked, genes: capped },
        new Set(entries.flatMap(({ ensemblId }) => (rows.has(ensemblId) ? [] : ensemblId))),
      );
      const sectionDeferred =
        sections.length > 0
          ? entries
              .slice(MAX_GENES_WITH_SECTIONS)
              .filter(({ ensemblId }) => rows.has(ensemblId))
              .map(({ ensemblId }) => ensemblId)
          : [];
      const deferred = [...sectionDeferred, ...unreadDeferred];

      const recordSections = sections.filter(isRecordSection);
      const genes = resolution.genes.flatMap((resolved): GeneProfile[] => {
        const { gene } = resolved;
        const row = rows.get(gene.ensemblId);
        if (!row) return [];
        const record = records.get(gene.ensemblId);
        const hasPartners = partners && detailed.includes(gene);
        return [
          {
            ...describeProfile(scope, resolved, row),
            ...(record && describeRecord(snapshot, gene, record, recordSections)),
            ...(hasPartners && {
              interactions: describePartners(snapshot, partners.partners(gene.ensemblId), {
                limit: partnerLimit,
                offset: partnerOffset,
              }),
            }),
          },
        ];
      });

      notices.push(
        ...describeUnresolved(resolution),
        ...describeDeferred(sectionDeferred.length, unreadDeferred.length, MAX_GENES),
        ...describeMissing(failures, entries),
        ...(wantsInteractions
          ? describeTruncatedPartners(genes)
          : describeIgnoredPartnerPaging(
              input.partner_limit,
              DEFAULT_PARTNER_LIMIT,
              partnerOffset,
            )),
      );
      if (wantsInteractions) {
        const longest = Math.max(0, ...genes.map((gene) => gene.interactions?.total ?? 0));
        noteOffsetPastEnd(scope, partnerOffset, longest, 'partner_offset');
      }
      finishAnswer(scope, creditsFor(genes));
      return {
        genes,
        deferred,
        sections_unavailable: [...failures],
        ...unresolvedGenes(resolution),
      };
    }),

  format: (result) => [{ type: 'text', text: renderGenes(result) }],
});

/** Only for data that is there: an empty section credits nobody. */
const creditsFor = (genes: readonly GeneProfile[]): CreditKey[] =>
  genes.flatMap((gene): CreditKey[] => [
    'protein_classes',
    ...gene.classes.map(({ source }) => source),
    ...(gene.main_locations.length > 0 || gene.subcellular?.locations.length
      ? (['subcellular'] as const)
      : []),
    ...(gene.interactions?.total ? (['partners'] as const) : []),
  ]);
