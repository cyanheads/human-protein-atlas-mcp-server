/**
 * @fileoverview Finds the cell lines of an HPA cancer group, their metadata,
 * TCGA primary-tumor similarity rankings, and optional nTPM gene expression.
 * @module mcp-server/tools/definitions/find-cell-lines.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { comparability } from '@/mcp-server/shared/caveats.js';
import { type CreditKey, genePageUrl } from '@/mcp-server/shared/credits.js';
import { finishAnswer, searchEnrichment, searchTrailer } from '@/mcp-server/shared/enrichment.js';
import {
  applyGeneCap,
  applyLimit,
  limitInput,
  MAX_GENE_INPUT,
  nextOffset,
  noteOffsetPastEnd,
  offsetInput,
} from '@/mcp-server/shared/limits.js';
import {
  geneIdentity,
  optionalChoice,
  optionalGeneListInput,
  optionalText,
  textInput,
  unresolvedGenes,
} from '@/mcp-server/shared/schemas.js';
import {
  cellLinesOutput,
  describeCellLine,
} from '@/mcp-server/tools/cell-lines/cell-lines-output.js';
import { renderCellLines } from '@/mcp-server/tools/cell-lines/cell-lines-text.js';
import {
  CELL_LINE_SORTS,
  rankCellLines,
  readGroupExpression,
  selectComparison,
} from '@/services/cell-lines/find-cell-lines.js';
import { resolveCellLineGroup } from '@/services/cell-lines/group-resolver.js';
import { useFile } from '@/services/index/index-store.js';
import {
  describeUnresolved,
  dropGenes,
  resolveGenes,
} from '@/services/vocabulary/gene-resolver.js';
import { withRelease } from '@/services/vocabulary/release.js';
import { given } from '@/utils/given.js';

const TOOL_NAME = 'hpa_find_cell_lines';
const DEFAULT_LIMIT = 25;
const MAX_LIMIT = 1000;
const MAX_GENES = 10;

export const findCellLinesTool = tool(TOOL_NAME, {
  title: 'Find cell lines',
  description:
    'Find the Human Protein Atlas cell lines of a cancer group (all 30 groups, including Non-cancerous and Uncategorized) with subtype, primary or metastasis origin, patient, collection site, Cellosaurus ID, TCGA primary-tumor similarity rankings (26 cohorts), and optional nTPM expression for up to 10 human genes in one search call. Rank by TCGA tumor similarity, first gene expression, or line name.',
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: true },
  input: z.object({
    cancer: textInput(
      'HPA cell-line cancer group, such as pancreatic cancer, breast cancer, or lymphoma (all 30 groups including Non-cancerous and Uncategorized); narrower cancer names and TCGA codes also resolve to their broader group. hpa_list_reference with topic cell_lines lists the groups.',
    ),
    genes: optionalGeneListInput(
      MAX_GENE_INPUT,
      'Optional human genes (symbol, synonym, Ensembl gene ID, or UniProt accession) to read nTPM expression for across this group. Reads up to 10 resolved genes per call; excess Ensembl IDs go to deferred, or fail when clamping is off.',
    ),
    compare_to: optionalText(
      'TCGA study code (such as LUAD, KIRC, BRCA) or full TCGA study name (such as Lung Adenocarcinoma) used for rank sorting. Omit to pick the study covering the most lines in the group (breaking ties to KIRC, LUAD, COAD, or GBM), or the cohort matching a narrower cancer input.',
    ),
    sort: optionalChoice(
      CELL_LINE_SORTS,
      'Order of returned lines: rank (TCGA tumor-similarity rank ascending, default for compared groups), expression (first resolved gene nTPM descending, unmeasured last), or name (alphabetical). Uncompared groups default to expression when genes are given, else name.',
    ),
    limit: limitInput(
      DEFAULT_LIMIT,
      'Cell lines per page. Default 25; a larger value returns at most 1,000 and says so.',
    ),
    offset: offsetInput(),
  }),
  output: cellLinesOutput,
  enrichment: searchEnrichment,
  enrichmentTrailer: searchTrailer,
  errors: [
    {
      reason: 'unknown_name',
      code: JsonRpcErrorCode.ValidationError,
      when: 'cancer is not one of HPA cell-line groups.',
      recovery:
        'Call hpa_list_reference with the topic named in this error, pass one of its group names, and repeat the call.',
      thrownBy: 'service',
    },
    {
      reason: 'invalid_compare_to',
      code: JsonRpcErrorCode.ValidationError,
      when: 'compare_to is unknown or does not apply to the chosen cancer group.',
      recovery:
        'Pass one of the TCGA study codes named in this error, or omit compare_to to use the group default or list an uncompared group.',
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
      reason: 'too_many_genes',
      code: JsonRpcErrorCode.ValidationError,
      when: 'More than 10 resolved genes were given and clamping is off.',
      recovery:
        'Split the genes list into batches of at most 10 resolved genes per call and repeat.',
      thrownBy: 'service',
    },
    {
      reason: 'data_loading',
      code: JsonRpcErrorCode.ServiceUnavailable,
      when: 'A cell-line data file is still downloading.',
      retryable: true,
      recovery:
        'Wait the seconds in retryAfter, then repeat this same call. hpa_list_reference with topic data_status shows progress.',
      thrownBy: 'service',
    },
    {
      reason: 'data_load_failed',
      code: JsonRpcErrorCode.ServiceUnavailable,
      when: 'The last download or load of a cell-line data file failed.',
      retryable: true,
      recovery:
        'Repeat the call after the seconds in retryAfter. hpa_list_reference with topic data_status names the file and the cause.',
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
        'Wait the seconds in retryAfter, then repeat this same call, with fewer genes if it happens again.',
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
      const group = resolveCellLineGroup(snapshot, input.cancer);
      const limit = applyLimit(scope, TOOL_NAME, input.limit, DEFAULT_LIMIT, MAX_LIMIT);
      const asked = resolveGenes(snapshot, input.genes ?? [], { max: MAX_GENE_INPUT });
      const { read, deferred } = applyGeneCap(scope, TOOL_NAME, asked.genes, MAX_GENES);

      const [cellLineReader, tcgaReader] = await Promise.all([
        useFile(scope, 'rna_cell_lines'),
        useFile(scope, 'rna_cell_line_tcga_comparison'),
      ]);
      const lines = cellLineReader.byDisease(group.name);
      const comparisonsByLine = tcgaReader.forLines(lines.map(({ cellLine }) => cellLine));
      const effectiveCompareTo =
        input.compare_to ??
        (group.defaultCompareTo !== undefined &&
        lines.some(({ cellLine }) =>
          comparisonsByLine
            .get(cellLine)
            ?.some(({ tcgaCode }) => tcgaCode === group.defaultCompareTo),
        )
          ? group.defaultCompareTo
          : undefined);
      const selection = selectComparison(group.name, lines, comparisonsByLine, effectiveCompareTo);

      const { dropped, valuesByGene } = await readGroupExpression(scope, group, read);
      const resolution = dropGenes({ ...asked, genes: read }, dropped);

      const ranked = rankCellLines({
        comparisonsByLine,
        groupName: group.name,
        lines,
        ...given({ requestedCompareTo: input.compare_to, requestedSort: input.sort }),
        resolvedGenes: resolution.genes,
        selection,
        valuesByGene,
      });

      const page = ranked.lines.slice(offset, offset + limit).map(describeCellLine);
      const hasExpression = page.some((line) => (line.expression?.length ?? 0) > 0);

      notices.push(
        ...(group.notice ? [group.notice] : []),
        ...describeUnresolved(resolution),
        ...(deferred.length > 0
          ? [
              `Expression is read for at most ${MAX_GENES} genes per call; repeat the call with the Ensembl IDs in deferred for the rest.`,
            ]
          : []),
        ...ranked.notices,
      );
      noteOffsetPastEnd(scope, offset, ranked.lines.length);

      const appliedFilters = [
        `cancer "${group.name}"`,
        ...(selection.comparedTo &&
        (input.compare_to !== undefined || ranked.effectiveSort === 'rank')
          ? [`compare_to ${selection.comparedTo.code} (${selection.comparedTo.name})`]
          : []),
        ...(resolution.genes.length > 0
          ? [`genes (${resolution.genes.map(({ gene }) => gene.symbol).join(', ')})`]
          : []),
      ].join('; ');

      scope.atEnd(() =>
        ctx.enrich({
          applied_filters: appliedFilters,
          sorted_by: ranked.sortedBy,
        }),
      );

      const credits: CreditKey[] = [
        'cell_line_rna',
        ...(selection.available.length > 0 ? (['cell_line_tcga'] as const) : []),
      ];
      finishAnswer(scope, credits);

      return {
        cancer: group.name,
        ...given({ compared_to: selection.comparedTo }),
        available_comparisons: [...selection.available],
        cell_lines: page,
        total: ranked.lines.length,
        ...given({ next_offset: nextOffset(offset, page.length, ranked.lines.length) }),
        genes: resolution.genes.map((resolved) => ({
          ...geneIdentity(resolved),
          page_url: genePageUrl(release, resolved.gene, 'cell line'),
        })),
        deferred: [...deferred],
        ...given({ comparability: hasExpression ? comparability('cell_line_rna') : undefined }),
        ...unresolvedGenes(resolution),
      };
    }),

  format: (result) => [{ type: 'text', text: renderCellLines(result) }],
});
