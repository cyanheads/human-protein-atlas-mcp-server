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
import { DISEASE_CONTROLS } from '@/services/index/types.js';
import { findChanges, type PlasmaQuestion, settleControl } from '@/services/plasma/comparison.js';
import { requireDisease } from '@/services/plasma/disease-name.js';
import { explainAnswer } from '@/services/plasma/explain-answer.js';
import { describeUnresolved, resolveGenes } from '@/services/vocabulary/gene-resolver.js';
import { withRelease } from '@/services/vocabulary/release.js';
import { given } from '@/utils/given.js';

const TOOL_NAME = 'hpa_search_disease_proteins';

const DEFAULT_LIMIT = 25;
const MAX_GENES = 100;
const MAX_LIMIT = 1000;

export const searchDiseaseProteinsTool = tool(TOOL_NAME, {
  title: 'Search disease proteins',
  description:
    'Find proteins whose level in blood plasma changes in a disease, or the diseases in which given proteins change, from the Human Protein Atlas disease profiles of 72 conditions. Each row is one assay with its log2 fold change, adjusted p, comparison group, and Olink panel when applicable. Rank inside one platform and Olink panel: Olink Explore 1536, Olink Explore HT, and SomaScan fold changes come from separate cohorts and scales.',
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
      z.number('Must be a number from 0 to 1.').min(0).max(1).default(0.05),
    ).describe('Largest adjusted p-value to keep. 1 returns every measured row.'),
    limit: limitInput(
      DEFAULT_LIMIT,
      'Rows per page. Default 25; a larger value returns at most 1,000 and says so.',
    ),
    offset: offsetInput(),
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
    if (input.disease === undefined && input.genes === undefined) {
      throw ctx.fail('no_subject', 'Neither disease nor genes was given.');
    }
    return await withRelease(ctx, async (scope) => {
      const { notices, snapshot } = scope;
      const { offset } = input;
      const asked = resolveGenes(snapshot, input.genes ?? []);
      const { read: capped, deferred } = applyGeneCap(scope, TOOL_NAME, asked.genes, MAX_GENES);
      const limit = applyLimit(scope, TOOL_NAME, input.limit, DEFAULT_LIMIT, MAX_LIMIT);
      const profiles = await useFile(scope, 'blood_pea_disease_de');
      const readResolution = { ...asked, genes: capped };
      const question = settleControl(profiles, {
        disease: input.disease === undefined ? undefined : requireDisease(profiles, input.disease),
        genes: input.genes && capped.map(({ gene }) => gene),
        control: input.control,
        platform: input.platform === 'any' ? undefined : input.platform,
        direction: input.direction,
        maxAdjustedP: input.max_adjusted_p,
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
          sorted_by:
            'platform and panel (Olink Explore 1536, Olink Explore HT, other Olink, SomaScan), then absolute log2 fold change, largest first, then adjusted p',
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
}: PlasmaQuestion): string =>
  [
    ...(disease === undefined ? [] : [`disease "${disease}"`]),
    ...(genes ? [`genes (${genes.length.toLocaleString('en-US')} resolved)`] : []),
    `control ${control}`,
    ...(platform ? [`platform ${platform}`] : []),
    ...(direction === 'any' ? [] : [`direction ${direction}`]),
    `adjusted p at most ${maxAdjustedP}`,
  ].join('; ');
