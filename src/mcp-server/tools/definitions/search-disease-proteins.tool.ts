/**
 * @fileoverview Finds proteins whose level in blood plasma changes in a disease, and
 * the diseases in which given proteins change.
 * @module mcp-server/tools/definitions/search-disease-proteins.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { finishAnswer, searchEnrichment, searchTrailer } from '@/mcp-server/shared/enrichment.js';
import {
  applyGeneCap,
  applyLimit,
  describeGeneCapDeferred,
  limitInput,
  MAX_GENE_INPUT,
  nextOffset,
  noteOffsetPastEnd,
  numberInput,
  offsetInput,
} from '@/mcp-server/shared/limits.js';
import {
  choice,
  optionalChoice,
  optionalGeneListInput,
  optionalText,
  unresolvedGenes,
} from '@/mcp-server/shared/schemas.js';
import { describeRow, diseaseOutput } from '@/mcp-server/tools/disease/disease-output.js';
import { renderDiseaseProteins } from '@/mcp-server/tools/disease/disease-text.js';
import { useFile } from '@/services/index/index-store.js';
import {
  DISEASE_CONTROLS,
  DISEASE_SORTS,
  type DiseaseSort,
  type MinPlatforms,
} from '@/services/index/types.js';
import {
  findChanges,
  type MultiPlatformQuestion,
  type PlasmaQuestion,
  settleControl,
} from '@/services/plasma/comparison.js';
import { requireDisease } from '@/services/plasma/disease-name.js';
import { explainAnswer, explainMultiPlatformAnswer } from '@/services/plasma/explain-answer.js';
import { describeUnresolved, resolveGenes } from '@/services/vocabulary/gene-resolver.js';
import { withRelease } from '@/services/vocabulary/release.js';
import { given } from '@/utils/given.js';

const TOOL_NAME = 'hpa_search_disease_proteins';

const DEFAULT_LIMIT = 25;
const DEFAULT_MAX_ADJUSTED_P = 0.05;
const MAX_GENES = 100;
const MAX_LIMIT = 1000;

const SORTED_BY: Readonly<Record<DiseaseSort, string>> = {
  fold_change:
    'platform and panel (Olink Explore 1536, Olink Explore HT, other Olink, SomaScan), then absolute log2 fold change, largest first, then adjusted p',
  adjusted_p:
    'platform and panel (Olink Explore 1536, Olink Explore HT, other Olink, SomaScan), then adjusted p, lowest first, then absolute log2 fold change',
  importance:
    'platform and panel (Olink Explore 1536, Olink Explore HT, other Olink, SomaScan), then model importance, highest first, then model runs chosen, then absolute log2 fold change, then adjusted p',
};

const MULTI_PLATFORM_SORTED_BY =
  'agreeing technologies (most first), then largest agreeing absolute log2 fold change, then lowest agreeing adjusted p, then Ensembl ID; rows grouped per protein in order Olink Explore 1536, Olink Explore HT, SomaScan';

export const searchDiseaseProteinsTool = tool(TOOL_NAME, {
  title: 'Search disease proteins',
  description:
    'Find proteins whose level in blood plasma changes in a disease, or the diseases in which given proteins change, from the Human Protein Atlas disease profiles of 72 conditions. Each row is one assay with its log2 fold change, adjusted p, comparison group, and Olink panel when applicable. Normally ranks inside one platform and Olink panel by fold_change, adjusted_p, or model importance; pass min_platforms (2 or 3) with disease to find proteins replicating in the same direction across Olink Explore 1536, Olink Explore HT, and SomaScan under all_other.',
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: true },
  input: z.object({
    disease: optionalText(
      'A condition HPA profiled, such as Ovarian cancer; hpa_list_reference with topic diseases lists them. Give disease, genes, or both.',
    ),
    genes: optionalGeneListInput(
      MAX_GENE_INPUT,
      'Symbol, synonym, Ensembl gene ID, or UniProt accession. Up to 100 resolved genes are read per call; the rest are listed in deferred. For a protein name from a paper, pass the symbol: CDH1 for E-cadherin. Without disease, every disease is searched for them.',
    ),
    control: optionalChoice(
      DISEASE_CONTROLS,
      'Who the disease is compared with: healthy people, other diseases of its class, or all other diseases. SomaScan has all_other only. Without it: healthy when HPA has any healthy row for this request, else all_other, and the result says which.',
    ),
    platform: choice(
      ['any', 'olink', 'somascan'],
      'any',
      'Keep one platform (olink covers both Explore 1536 and Explore HT). SomaScan covers more proteins, for 30 of the 72 conditions.',
    ),
    direction: choice(
      ['any', 'up', 'down'],
      'any',
      'up keeps proteins that are higher in the disease than in the control, down those that are lower.',
    ),
    max_adjusted_p: numberInput(
      z.number('Must be a number from 0 to 1.').min(0).max(1).optional(),
    ).describe(
      'Largest adjusted p-value to keep. Defaults to 0.05 for fold_change and adjusted_p; omitted under importance (no cutoff unless given). 1 returns every measured row. Ignored when min_platforms is set.',
    ),
    sort: optionalChoice(
      DISEASE_SORTS,
      'Order inside each platform and Olink panel: fold_change (largest absolute log2 fold change first, default), adjusted_p (lowest adjusted p first), or importance (highest model_importance first, keeping only rows with published model importance and skipping the default adjusted p cutoff unless max_adjusted_p is given). Read model_selected_in and adjusted_p beside model_importance, since a high importance from one model run can still have a high adjusted p. Ignored when min_platforms is set.',
    ),
    min_platforms: numberInput(z.literal([2, 3], 'Must be 2 or 3.').optional()).describe(
      'Find proteins that change in the same direction (adjusted p < 0.05 and |log2 fold change| >= 0.5) on at least 2 or 3 technologies (Olink Explore 1536, Olink Explore HT, SomaScan) under control all_other. Requires disease, platform any, and control omitted or all_other. When set, limit and offset count proteins (returning every measured technology row per protein), and sort and max_adjusted_p are ignored.',
    ),
    limit: limitInput(
      DEFAULT_LIMIT,
      'Rows per page (or proteins per page when min_platforms is set). Default 25; a larger value returns at most 1,000 and says so.',
    ),
    offset: offsetInput(
      'Rows to skip (or proteins to skip when min_platforms is set). Pass next_offset from the last response, with every other input unchanged.',
    ),
  }),
  output: diseaseOutput,
  enrichment: searchEnrichment,
  enrichmentTrailer: searchTrailer,
  errors: [
    {
      reason: 'no_subject',
      code: JsonRpcErrorCode.ValidationError,
      when: 'Neither disease nor genes was given.',
      recovery:
        'Pass disease, genes, or both. hpa_list_reference with topic diseases lists the 72 conditions.',
    },
    {
      reason: 'incompatible_with_min_platforms',
      code: JsonRpcErrorCode.ValidationError,
      when: 'min_platforms was given without disease, with platform other than any, or with control other than all_other.',
      recovery:
        'Pass disease, leave platform as any, and omit control or pass all_other, then repeat the call.',
    },
    {
      reason: 'unknown_name',
      code: JsonRpcErrorCode.ValidationError,
      when: 'The disease is not one that HPA profiled.',
      recovery:
        'Call hpa_list_reference with the topic named in this error, pass one of its values, and repeat the call.',
      thrownBy: 'service',
    },
    {
      reason: 'too_many_genes',
      code: JsonRpcErrorCode.ValidationError,
      when: 'More than 100 resolved genes were given and clamping is off.',
      recovery: 'Split genes into batches of at most 100 per call and repeat.',
      thrownBy: 'service',
    },
    {
      reason: 'limit_too_large',
      code: JsonRpcErrorCode.ValidationError,
      when: 'limit is over the cap and clamping is off.',
      recovery:
        'Repeat the call with limit at or below the cap named in this error, then continue with offset.',
      thrownBy: 'service',
    },
    {
      reason: 'deadline_exceeded',
      code: JsonRpcErrorCode.Timeout,
      when: 'The call used its 50 seconds.',
      retryable: true,
      recovery:
        'Repeat this same call. Parts already read are kept, so it continues from there; ask for fewer genes if it happens again.',
      thrownBy: 'service',
    },
    {
      reason: 'data_loading',
      code: JsonRpcErrorCode.ServiceUnavailable,
      when: 'The file with the disease profiles is still downloading.',
      retryable: true,
      recovery:
        'Wait the seconds in retryAfter, then repeat this same call. hpa_list_reference with topic data_status shows progress.',
      thrownBy: 'service',
    },
    {
      reason: 'data_load_failed',
      code: JsonRpcErrorCode.ServiceUnavailable,
      when: 'The last download or load of the file with the disease profiles failed.',
      retryable: true,
      recovery:
        'Repeat the call after the seconds in retryAfter. hpa_list_reference with topic data_status names the file and the cause.',
      thrownBy: 'service',
    },
  ],

  async handler(input, ctx) {
    if (input.min_platforms !== undefined) {
      const problems: string[] = [];
      if (input.disease === undefined) problems.push('disease is required');
      if (input.platform !== 'any') problems.push('platform must be any');
      if (input.control !== undefined && input.control !== 'all_other') {
        problems.push('control must be omitted or all_other');
      }
      if (problems.length > 0) {
        throw ctx.fail(
          'incompatible_with_min_platforms',
          `min_platforms cannot be used with this request: ${problems.join('; ')}.`,
        );
      }
    }
    if (input.disease === undefined && input.genes === undefined) {
      throw ctx.fail('no_subject', 'Neither disease nor genes was given.');
    }
    return await withRelease(ctx, async (scope) => {
      const { notices, snapshot } = scope;
      const { offset } = input;
      const asked = resolveGenes(snapshot, input.genes ?? [], { max: MAX_GENE_INPUT });
      const { read: capped, deferred } = applyGeneCap(scope, TOOL_NAME, asked.genes, MAX_GENES);
      const minPlatforms: MinPlatforms | undefined = input.min_platforms;
      const limit = applyLimit(
        scope,
        TOOL_NAME,
        input.limit,
        DEFAULT_LIMIT,
        MAX_LIMIT,
        minPlatforms !== undefined ? 'proteins' : undefined,
      );
      const profiles = await useFile(scope, 'blood_pea_disease_de');
      const readResolution = { ...asked, genes: capped };

      if (minPlatforms !== undefined && input.disease !== undefined) {
        const disease = requireDisease(profiles, input.disease);
        const genes = input.genes && capped.map(({ gene }) => gene);
        const question: MultiPlatformQuestion = {
          disease,
          genes,
          direction: input.direction,
          minPlatforms,
        };
        const page = profiles.searchByPlatforms({
          disease,
          ensemblIds: genes?.map(({ ensemblId }) => ensemblId),
          direction: input.direction,
          minPlatforms,
          limit,
          offset,
        });

        notices.push(
          ...describeUnresolved(asked),
          ...(deferred.length > 0
            ? [describeGeneCapDeferred(MAX_GENES, ' and control set to all_other')]
            : []),
          ...(input.control === undefined
            ? [
                'control was not given; min_platforms compares across technologies against all other diseases, so control is all_other.',
              ]
            : []),
          ...describeIgnoredForMinPlatforms(
            input.sort !== undefined,
            input.max_adjusted_p !== undefined,
          ),
          ...explainMultiPlatformAnswer(profiles, question, page),
        );
        noteOffsetPastEnd(scope, offset, page.total);
        scope.atEnd(() =>
          ctx.enrich({
            applied_filters: describeMultiPlatformQuestion(question),
            sorted_by: MULTI_PLATFORM_SORTED_BY,
          }),
        );
        finishAnswer(scope, ['plasma']);
        return {
          rows: page.rows.map((row) => describeRow(snapshot, readResolution, row)),
          groups: page.groups.map((group) => ({ control: 'all_other' as const, ...group })),
          total: page.total,
          ...given({ next_offset: nextOffset(offset, page.proteinsReturned, page.total) }),
          applied_control: 'all_other' as const,
          min_platforms: minPlatforms,
          deferred: [...deferred],
          ...unresolvedGenes(asked),
        };
      }

      const sort: DiseaseSort = input.sort ?? 'fold_change';
      const maxAdjustedP =
        input.max_adjusted_p ?? (sort === 'importance' ? undefined : DEFAULT_MAX_ADJUSTED_P);
      const question = settleControl(profiles, {
        disease: input.disease === undefined ? undefined : requireDisease(profiles, input.disease),
        genes: input.genes && capped.map(({ gene }) => gene),
        control: input.control,
        platform: input.platform === 'any' ? undefined : input.platform,
        direction: input.direction,
        maxAdjustedP,
        sort,
      });
      const page = findChanges(profiles, question, { limit, offset });

      notices.push(
        ...describeUnresolved(asked),
        ...(deferred.length > 0
          ? [describeGeneCapDeferred(MAX_GENES, ` and control set to ${question.control}`)]
          : []),
        ...explainAnswer(profiles, snapshot, question, page, offset),
      );
      noteOffsetPastEnd(scope, offset, page.total);
      scope.atEnd(() =>
        ctx.enrich({
          applied_filters: describeQuestion(question),
          sorted_by: SORTED_BY[sort],
        }),
      );
      finishAnswer(scope, ['plasma']);
      return {
        rows: page.rows.map((row) => describeRow(snapshot, readResolution, row)),
        groups: page.groups.map((group) => ({ control: question.control, ...group })),
        total: page.total,
        ...given({ next_offset: nextOffset(offset, page.rows.length, page.total) }),
        applied_control: question.control,
        deferred: [...deferred],
        ...unresolvedGenes(asked),
      };
    });
  },

  format: (result) => [{ type: 'text', text: renderDiseaseProteins(result) }],
});

const describeQuestion = ({
  control,
  direction,
  disease,
  genes,
  maxAdjustedP,
  platform,
  sort,
}: PlasmaQuestion): string =>
  [
    ...(disease === undefined ? [] : [`disease "${disease}"`]),
    ...(genes ? [`genes (${genes.length.toLocaleString('en-US')} resolved)`] : []),
    `control ${control}`,
    ...(platform ? [`platform ${platform}`] : []),
    ...(direction === 'any' ? [] : [`direction ${direction}`]),
    ...(sort === 'importance' ? ['with model importance'] : []),
    ...(maxAdjustedP === undefined ? [] : [`adjusted p at most ${maxAdjustedP}`]),
  ].join('; ');

const describeMultiPlatformQuestion = ({
  direction,
  disease,
  genes,
  minPlatforms,
}: MultiPlatformQuestion): string =>
  [
    `disease "${disease}"`,
    ...(genes ? [`genes (${genes.length.toLocaleString('en-US')} resolved)`] : []),
    'control all_other',
    ...(direction === 'any' ? [] : [`direction ${direction}`]),
    `min_platforms ${minPlatforms} (adjusted p < 0.05, |log2 fold change| >= 0.5)`,
  ].join('; ');

function describeIgnoredForMinPlatforms(hasSort: boolean, hasMaxAdjustedP: boolean): string[] {
  if (hasSort && hasMaxAdjustedP) {
    return [
      "sort and max_adjusted_p were ignored because min_platforms applies HPA's cross-technology cutoffs (adjusted p < 0.05 and |log2 fold change| >= 0.5) and orders by agreeing technologies.",
    ];
  }
  if (hasSort) {
    return [
      'sort was ignored because min_platforms orders proteins by agreeing technologies, largest agreeing fold change, and lowest agreeing adjusted p.',
    ];
  }
  if (hasMaxAdjustedP) {
    return [
      "max_adjusted_p was ignored because min_platforms applies HPA's fixed cutoffs (adjusted p < 0.05 and |log2 fold change| >= 0.5).",
    ];
  }
  return [];
}
