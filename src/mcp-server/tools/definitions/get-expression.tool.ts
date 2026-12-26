/**
 * @fileoverview Reads expression values for a list of genes, and ranks a named
 * tissue or cell type against every other name in the same source.
 * @module mcp-server/tools/definitions/get-expression.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { caveatsFor } from '@/mcp-server/shared/caveats.js';
import { genePageUrl } from '@/mcp-server/shared/credits.js';
import { baseEnrichment, baseTrailer, finishAnswer } from '@/mcp-server/shared/enrichment.js';
import {
  applyGeneCap,
  applyLimit,
  describeGeneCapDeferred,
  limitInput,
  MAX_GENE_INPUT,
  nextOffset,
  noteOffsetPastEnd,
  offsetInput,
} from '@/mcp-server/shared/limits.js';
import {
  geneIdentity,
  geneListInput,
  optionalChoiceList,
  optionalTextList,
  unresolvedGenes,
} from '@/mcp-server/shared/schemas.js';
import { describeUnavailable } from '@/mcp-server/shared/settle-parts.js';
import { expressionOutput } from '@/mcp-server/tools/expression/expression-output.js';
import { describeSource, listLength } from '@/mcp-server/tools/expression/expression-rows.js';
import { renderExpression } from '@/mcp-server/tools/expression/expression-text.js';
import { describeGaps } from '@/mcp-server/tools/expression/gaps.js';
import { readExpression } from '@/mcp-server/tools/expression/read-expression.js';
import { planReading } from '@/services/expression/reading-plan.js';
import { SECRETOME_LABELS } from '@/services/vocabulary/filter-values.js';
import {
  describeUnresolved,
  dropGenes,
  resolveGenes,
} from '@/services/vocabulary/gene-resolver.js';
import { withRelease } from '@/services/vocabulary/release.js';
import { VALUE_SOURCES } from '@/services/vocabulary/sources.js';
import { given } from '@/utils/given.js';

const TOOL_NAME = 'hpa_get_expression';

const DEFAULT_LIMIT = 10;
const MAX_GENES = 50;
/** One gene over every cell line fits, and 50 genes over every single-cell type. */
const MAX_VALUES = 20_000;

export const getExpressionTool = tool(TOOL_NAME, {
  title: 'Get expression',
  description:
    'Read expression values for human genes (up to 50 per call; extra genes are listed in deferred) in one or more Human Protein Atlas sources: RNA in tissues, single-cell types, brain, immune cells, and cell lines, and protein by mass spectrometry or antibody staining. Name a tissue or cell type in focus to see how it ranks and what comes next, which is how to judge a marker. Each source has its own unit, so compare inside a source, never across.',
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: true },
  input: z.object({
    genes: geneListInput(
      MAX_GENE_INPUT,
      'Symbol, synonym, Ensembl gene ID, or UniProt accession. Up to 50 resolved genes are read per call; the rest are listed in deferred. For a protein name from a paper, pass the symbol: CDH1 for E-cadherin.',
    ),
    sources: optionalChoiceList(
      VALUE_SOURCES,
      'Default tissue_rna, which holds tissues only; name cell_type_rna to see which cell types express a gene. With focus, the default is every source that has a focus name. tissue_rna_hpa, tissue_rna_gtex, and tissue_rna_fantom are read only when named.',
    ),
    focus: optionalTextList(
      20,
      'Tissue, cell type, or cell line names to rank against all others, such as liver or hepatocytes. A class group such as Brain or Intestine counts as its highest member.',
    ),
    limit: limitInput(
      DEFAULT_LIMIT,
      'Names per gene and source, highest first. Default 10, so each gene lists its own top 10; to compare genes on the same names, put them in focus and pass 0, which returns only the focus. One call returns at most 20,000 values, so a larger limit is lowered to 20,000 ÷ (genes × sources) and says so.',
      0,
    ),
    offset: offsetInput(
      'Names to skip in every ranked list. Pass next_offset from the last response, with every other input unchanged.',
    ),
  }),
  output: expressionOutput,
  enrichment: baseEnrichment,
  enrichmentTrailer: baseTrailer,
  errors: [
    {
      reason: 'unknown_name',
      code: JsonRpcErrorCode.ValidationError,
      when: 'A focus name is in no source at all.',
      recovery:
        'Call hpa_list_reference with the topic named in this error, pass one of its values, and repeat the call.',
      thrownBy: 'service',
    },
    {
      reason: 'too_many_genes',
      code: JsonRpcErrorCode.ValidationError,
      when: 'More than 50 resolved genes were given and clamping is off.',
      recovery: 'Split genes into batches of at most 50 per call and repeat.',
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
        'Wait the seconds in retryAfter, then repeat this same call, with fewer genes or sources if it happens again.',
      thrownBy: 'service',
    },
    {
      reason: 'deadline_exceeded',
      code: JsonRpcErrorCode.Timeout,
      when: 'The call used its 50 seconds.',
      retryable: true,
      recovery:
        'Repeat this same call. Parts already read are kept, so it continues from there; ask for fewer genes or sources if it happens again.',
      thrownBy: 'service',
    },
    {
      reason: 'data_loading',
      code: JsonRpcErrorCode.ServiceUnavailable,
      when: 'A data file the call needs is still downloading.',
      retryable: true,
      recovery:
        'Wait the seconds in retryAfter, then repeat this same call. hpa_list_reference with topic data_status shows progress.',
      thrownBy: 'service',
    },
    {
      reason: 'data_load_failed',
      code: JsonRpcErrorCode.ServiceUnavailable,
      when: 'The last download or load of a needed file failed.',
      retryable: true,
      recovery:
        'Repeat the call after the seconds in retryAfter. hpa_list_reference with topic data_status names the file and the cause.',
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
      const { notices, release, snapshot } = scope;
      const { offset } = input;
      const asked = resolveGenes(snapshot, input.genes, { max: MAX_GENE_INPUT });
      const { read: capped, deferred } = applyGeneCap(scope, TOOL_NAME, asked.genes, MAX_GENES);
      const plan = planReading(snapshot, input.focus, input.sources);
      const lists = Math.max(1, capped.length) * plan.sources.length;
      const limit = applyLimit(
        scope,
        TOOL_NAME,
        input.limit,
        DEFAULT_LIMIT,
        Math.floor(MAX_VALUES / lists),
        'names for each gene and source',
      );

      const reading = await readExpression(
        scope,
        capped.map(({ gene }) => gene.ensemblId),
        plan.sources,
      );
      const resolution = dropGenes({ ...asked, genes: capped }, reading.dropped);
      const genes = resolution.genes.map(({ gene }) => gene);
      const inSources = reading.sources.flatMap(({ source, genes: held }) =>
        genes.flatMap(({ ensemblId }) => {
          const gene = held.get(ensemblId);
          return gene ? { source, gene } : [];
        }),
      );
      const longest = Math.max(0, ...inSources.map(({ gene }) => listLength(gene)));

      notices.push(
        ...describeUnresolved(resolution),
        ...(deferred.length > 0 ? [describeGeneCapDeferred(MAX_GENES)] : []),
        ...plan.notices,
        ...describeUnavailable(reading.failed, 'sources'),
        ...describeGaps(reading.sources, genes),
      );
      if (limit > 0) noteOffsetPastEnd(scope, offset, longest);
      else if (plan.focus.size === 0) {
        notices.push('limit 0 returns only the focus, and there is none in this answer.');
      }

      const sources = reading.sources.map(({ source }) => source);
      finishAnswer(scope, sources);
      return {
        sources: reading.sources.map((source) =>
          describeSource(source, genes, plan.focus.get(source.source), { limit, offset }),
        ),
        genes: resolution.genes.map((resolved) => ({
          ...geneIdentity(resolved),
          ...given({
            secretome_location: reading.secretomeLocations.get(resolved.gene.ensemblId),
          }),
          page_url: genePageUrl(release, resolved.gene),
        })),
        deferred: [...deferred],
        ...given({
          next_offset: nextOffset(offset, Math.min(limit, longest - offset), longest),
        }),
        focus_not_in_source: plan.missing.map(({ source, name, useInstead, note }) => ({
          source,
          name,
          ...given({ use_instead: useInstead, note }),
        })),
        sources_unavailable: reading.failed.map(({ part, reason, retryAfter }) => ({
          source: part,
          reason,
          ...given({ retry_after: retryAfter }),
        })),
        ...unresolvedGenes(resolution),
        caveats: caveatsFor({
          classes: inSources.flatMap(({ source, gene }) =>
            gene.kind === 'values' && gene.classification?.class
              ? { source, class: gene.classification.class }
              : [],
          ),
          secretedToBlood: Array.from(reading.secretomeLocations.values()).includes(
            SECRETOME_LABELS.blood,
          ),
          // A source that measured none of the genes leaves nothing to misread.
          sources: sources.filter((source) =>
            inSources.some((held) => held.source === source && listLength(held.gene) > 0),
          ),
        }),
      };
    }),

  format: (result) => [{ type: 'text', text: renderExpression(result) }],
});
