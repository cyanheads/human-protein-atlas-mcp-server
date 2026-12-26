/**
 * @fileoverview Finds genes by name, by where they are expressed, and by what they
 * are, and annotates a list of genes with its specificity classes.
 * @module mcp-server/tools/definitions/search-genes.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import type { CreditKey } from '@/mcp-server/shared/credits.js';
import { finishAnswer, searchEnrichment, searchTrailer } from '@/mcp-server/shared/enrichment.js';
import {
  applyLimit,
  limitInput,
  MAX_GENE_INPUT,
  nextOffset,
  noteOffsetPastEnd,
  numberInput,
  offsetInput,
} from '@/mcp-server/shared/limits.js';
import {
  choice,
  offByDefault,
  optionalChoice,
  optionalChoiceList,
  optionalGeneListInput,
  optionalObject,
  optionalObjectList,
  optionalQuery,
  optionalText,
  optionalTextList,
  requiredChoice,
  textInput,
  unresolvedGenes,
} from '@/mcp-server/shared/schemas.js';
import { pageGenes } from '@/mcp-server/tools/search/page-genes.js';
import { searchOutput } from '@/mcp-server/tools/search/search-output.js';
import {
  chooseFields,
  columnsToShow,
  describeGene,
} from '@/mcp-server/tools/search/search-rows.js';
import { renderSearch } from '@/mcp-server/tools/search/search-text.js';
import { readGenes } from '@/services/atlas/search-api.js';
import { findGenes } from '@/services/gene-search/find-genes.js';
import { explainNoMatches } from '@/services/gene-search/no-matches.js';
import { planSearch } from '@/services/gene-search/plan-search.js';
import { SORTS } from '@/services/gene-search/sort-plan.js';
import {
  describeUnresolved,
  dropGenes,
  resolveGenes,
} from '@/services/vocabulary/gene-resolver.js';
import { withRelease } from '@/services/vocabulary/release.js';
import {
  CLASS_SOURCES,
  type ClassSource,
  LIMIT_SOURCES,
  STAINING_LEVELS,
} from '@/services/vocabulary/sources.js';
import { CLASS_LEVELS, KEYWORD_TYPES, SECRETED_TO } from '@/services/vocabulary/types.js';
import { given } from '@/utils/given.js';

const TOOL_NAME = 'hpa_search_genes';

const DEFAULT_LIMIT = 25;
const MAX_LIMIT = 1000;

/** Inputs that select genes. The others shape the answer. */
const FILTERS = [
  'query',
  'genes',
  'elevated_in',
  'value_limits',
  'protein_class',
  'keyword',
  'location',
  'secreted_to',
  'stained_cell_type',
  'prognostic',
  'tumor_protein',
  'advanced_query',
] as const;

const DEFAULT_CLASSES: readonly ClassSource[] = ['tissue_rna', 'cell_type_rna'];

const SURVIVAL_CAVEAT =
  'HPA splits patients at the RNA level with the lowest log-rank p, so each p overstates significance, and a survival association is not a cause.';

const bound = (description: string) => numberInput(z.number().optional()).describe(description);

export const searchGenesTool = tool(TOOL_NAME, {
  title: 'Search genes',
  description:
    'Find human genes by name; by where the Human Protein Atlas finds them expressed (tissue, cell type, brain region, immune cell, cell line, or cancer) or located in the cell; by survival association or tumor protein change in a cancer; or by protein class, keyword, or secretion. Also annotates a list of genes with their specificity classes. Filters combine with AND, and at least one is required. hpa_list_reference lists the names they take.',
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: true },
  input: z.object({
    query: optionalText(
      'Words from the symbol, synonyms, or full name, such as insulin receptor. Each must start a word there, and all must match. It reads names alone: a tissue, disease, or function goes in its own filter.',
    ),
    genes: optionalGeneListInput(
      MAX_GENE_INPUT,
      "Only these genes, by symbol, synonym, Ensembl gene ID, or UniProt accession. Alone, it annotates the list; set limit to the list's length.",
    ),
    elevated_in: optionalObjectList(
      {
        source: requiredChoice(
          CLASS_SOURCES,
          'Where the classes are from, such as tissue_rna for tissues, cell_type_rna for single-cell types, immune_cell_rna for sorted blood cells, or cancer_rna for tumors.',
        ),
        name: textInput(
          'Tissue, cell type, brain region, immune cell, cell line, or cancer, as the source names it: liver in tissue_rna, hepatocytes in cell_type_rna.',
        ),
        level: choice(
          CLASS_LEVELS,
          'any',
          'enriched: at least four times higher here than in any other name. group_enriched: the same for a few names together, this one among them. enhanced: at least four times the mean of all names. any (default): one of these three. highest: its highest value is here, elevated or not.',
        ),
      },
      5,
      'Places the gene is elevated in, all required.',
    ),
    value_limits: optionalObjectList(
      {
        source: requiredChoice(LIMIT_SOURCES, 'Where the value comes from.'),
        name: textInput(
          'Tissue, cell type, brain region, or immune cell that the source measures. tissue_protein_ihc takes tissues only.',
        ),
        min: bound("Lowest value, in the source's unit."),
        max: bound("Highest value, in the source's unit. RNA counts as detected from 1 up."),
        min_level: optionalChoice(STAINING_LEVELS, 'tissue_protein_ihc only: weakest staining.'),
        max_level: optionalChoice(STAINING_LEVELS, 'tissue_protein_ihc only: strongest staining.'),
      },
      10,
      'Limits on the value at a place, all required. RNA is in nTPM, or nCPM for cell_type_rna and brain_cell_type_rna; the two mass spectrometry sources are intensities on a scale of their own. tissue_protein_ihc takes min_level and max_level instead of min and max, and a tissue counts by its strongest cell type. A gene not measured there never passes. With no other filter this reads every gene and takes about 20 seconds.',
    ),
    protein_class: optionalTextList(
      5,
      'HPA classes, all required, such as Predicted membrane proteins.',
    ),
    keyword: optionalObject(
      {
        type: requiredChoice(KEYWORD_TYPES, 'Kind of keyword.'),
        value: textInput('The keyword, such as Diabetes mellitus.'),
      },
      'A UniProt keyword.',
    ),
    location: optionalText('Place in the cell by immunofluorescence, such as Plasma membrane.'),
    location_role: choice(
      ['any', 'main'],
      'any',
      'main keeps genes whose main location it is. Needs location.',
    ),
    secreted_to: optionalChoice(
      SECRETED_TO,
      'Where HPA places a protein it predicts to be secreted. intracellular_and_membrane holds those that stay with the cell after all.',
    ),
    stained_cell_type: optionalObject(
      {
        tissue: textInput('Tissue that was stained, such as pancreas.'),
        cell_type: textInput('Cell type in it, such as beta cells.'),
      },
      'Cell type by multiplex staining, which separates types that single-cell data pools. Few genes were tested, so one that is not returned may never have been.',
    ),
    prognostic: optionalObject(
      {
        cancer: textInput('Cancer, such as renal cancer.'),
        direction: choice(
          ['any', 'favorable', 'unfavorable'],
          'any',
          'Default any. favorable means high expression goes with longer survival.',
        ),
        validated_only: offByDefault(
          'Default false. true keeps results that a second cohort confirmed.',
        ),
      },
      'Genes whose RNA goes with survival in a cancer.',
    ),
    tumor_protein: optionalObject(
      {
        cancer: textInput('Cancer, such as lung cancer.'),
        direction: choice(['any', 'up', 'down'], 'any', 'Default any. up means more in the tumor.'),
      },
      'Protein that differs between tumor and normal tissue: by more than 0.5 in log2 fold change, with adjusted p below 0.05. Each gene then has its change in every cancer searched.',
    ),
    advanced_query: optionalQuery(
      "HPA's own search string, field:value;value AND field:value, for anything without an input here, such as chromosome:7. Commas mean OR inside a value; NOT is allowed and also returns genes HPA never tested; OR between fields is not.",
    ),
    show_classes: optionalChoiceList(
      CLASS_SOURCES,
      'Sources whose specificity class to show for each gene. Default tissue_rna and cell_type_rna; sources used in filters are added.',
    ),
    sort: optionalChoice(
      SORTS,
      "value is highest first at the first place in elevated_in, else at the first value limit with a lower bound. specificity is that place's specificity score, or tissue_rna's without one. survival is the lowest log-rank p that matches prognostic. tumor_protein is the largest fold change that matches the tumor_protein filter, in its direction. Default: value when a place is given, else relevance with query, else survival with prognostic, else tumor_protein with that filter, else gene.",
    ),
    limit: limitInput(
      DEFAULT_LIMIT,
      'Default 25; a larger value returns at most 1,000 and says so.',
    ),
    offset: offsetInput(),
  }),
  output: searchOutput,
  enrichment: searchEnrichment,
  enrichmentTrailer: searchTrailer,
  errors: [
    {
      reason: 'no_filter',
      code: JsonRpcErrorCode.ValidationError,
      when: 'No filter was given.',
      recovery:
        'Pass query, genes, elevated_in, or another filter. hpa_list_reference with topic sources lists what elevated_in accepts.',
    },
    {
      reason: 'bad_value_limit',
      code: JsonRpcErrorCode.ValidationError,
      when: 'A value limit has no bound, min above max, or the wrong kind of bound for its source.',
      recovery:
        'Give min or max for a numeric source, or min_level or max_level for tissue_protein_ihc, with the lower bound first, and repeat the call.',
      thrownBy: 'service',
    },
    {
      reason: 'cancer_not_covered',
      code: JsonRpcErrorCode.ValidationError,
      when: 'The dataset behind this filter does not cover the cancer.',
      recovery:
        'Repeat the call with a cancer listed in this error, or without this filter. For genes you already have, hpa_get_cancer_evidence reads every dataset that covers this cancer.',
      thrownBy: 'service',
    },
    {
      reason: 'bad_query',
      code: JsonRpcErrorCode.ValidationError,
      when: 'advanced_query has an unknown field, an unknown value, or OR between fields.',
      recovery:
        'Call hpa_list_reference with topic search_fields for the accepted fields and values, then repeat the call. Use commas for alternatives inside one field.',
      thrownBy: 'service',
    },
    {
      reason: 'query_refused',
      code: JsonRpcErrorCode.ValidationError,
      when: 'HPA answered 400, or the filters make a longer search than it accepts.',
      recovery: 'Shorten or remove advanced_query, or remove filters, then repeat the call.',
      thrownBy: 'service',
    },
    {
      reason: 'unknown_name',
      code: JsonRpcErrorCode.ValidationError,
      when: "A filter value is not in HPA's vocabulary.",
      recovery:
        'Call hpa_list_reference with the topic named in this error, pass one of its values, and repeat the call.',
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
      recovery: 'Wait the seconds in retryAfter, then repeat this same call.',
      thrownBy: 'service',
    },
    {
      reason: 'deadline_exceeded',
      code: JsonRpcErrorCode.Timeout,
      when: 'The call used its 50 seconds.',
      retryable: true,
      recovery: 'Repeat this same call. Parts already read are kept, so it continues from there.',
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

  async handler(input, ctx) {
    if (FILTERS.every((filter) => input[filter] === undefined)) {
      throw ctx.fail('no_filter', 'No filter was given.');
    }
    return await withRelease(ctx, async (scope) => {
      const { notices, snapshot } = scope;
      const { offset } = input;
      const limit = applyLimit(scope, TOOL_NAME, input.limit, DEFAULT_LIMIT, MAX_LIMIT);

      const asked = resolveGenes(snapshot, input.genes ?? [], { max: MAX_GENE_INPUT });
      const search = planSearch(snapshot, {
        query: input.query,
        geneIds: input.genes && asked.genes.map(({ gene }) => gene.ensemblId),
        limits: input.value_limits,
        sort: input.sort,
        filters: {
          elevatedIn: input.elevated_in,
          proteinClasses: input.protein_class,
          keyword: input.keyword,
          location:
            input.location === undefined
              ? undefined
              : { name: input.location, mainOnly: input.location_role === 'main' },
          secretedTo: input.secreted_to,
          stainedCellType: input.stained_cell_type && {
            tissue: input.stained_cell_type.tissue,
            cellType: input.stained_cell_type.cell_type,
          },
          prognostic: input.prognostic && {
            cancer: input.prognostic.cancer,
            direction: input.prognostic.direction,
            validatedOnly: input.prognostic.validated_only,
          },
          tumorProtein: input.tumor_protein,
          advancedQuery: input.advanced_query,
        },
      });

      const found = await findGenes(scope, search);
      const page = await pageGenes(scope, search, found.genes, { limit, offset });
      const shown = chooseFields(search, input.show_classes ?? DEFAULT_CLASSES);
      const rows = await readGenes(
        scope,
        page.genes.map(({ ensemblId }) => ensemblId),
        columnsToShow(shown),
      );
      const gone = page.genes.filter(({ ensemblId }) => !rows.has(ensemblId));
      const resolution = dropGenes(
        asked,
        new Set([...found.dropped, ...gone.map(({ ensemblId }) => ensemblId)]),
      );
      const askedFor = new Map(asked.genes.map((resolved) => [resolved.gene.ensemblId, resolved]));
      const total = found.genes.length - gone.length;
      const nothing =
        found.genes.length === 0 ? await explainNoMatches(scope, search, found) : undefined;

      notices.push(
        ...describeUnresolved(resolution),
        ...(total > 0 && search.query?.notice ? [search.query.notice] : []),
        ...search.clauses.flatMap(({ notice }) => notice ?? []),
        ...(search.sort.notice ? [search.sort.notice] : []),
        ...(input.location_role === 'main' && input.location === undefined
          ? ['location_role needs location, so it was not applied.']
          : []),
        ...(search.survival && rows.size > 0 ? [SURVIVAL_CAVEAT] : []),
        ...(page.notice && rows.size > 0 ? [page.notice] : []),
        ...(nothing?.notices ?? []),
      );
      noteOffsetPastEnd(scope, offset, total);

      scope.atEnd(() => ctx.enrich({ applied_filters: search.applied, sorted_by: page.sortedBy }));
      finishAnswer(scope, creditsFor(input, shown, page.genes.length > 0));
      return {
        genes: page.genes.flatMap((gene) => {
          const { ensemblId } = gene;
          const row = rows.get(ensemblId);
          const resolved = askedFor.get(ensemblId) ?? { gene, inputs: [] };
          return row
            ? describeGene(snapshot, resolved, row, shown, page.changes?.get(ensemblId))
            : [];
        }),
        total,
        ...given({ next_offset: nextOffset(offset, page.genes.length, found.genes.length) }),
        ...(found.unmeasured > 0 && { unmeasured_excluded: found.unmeasured }),
        ...(nothing &&
          nothing.filterCounts.length > 0 && {
            filter_counts: [...nothing.filterCounts],
          }),
        ...unresolvedGenes(resolution),
      };
    });
  },

  format: (result) => [{ type: 'text', text: renderSearch(result) }],
});

/** The data behind the filters, and behind the columns when there are rows. */
function creditsFor(
  input: { prognostic?: unknown; tumor_protein?: unknown },
  { classes, places }: ReturnType<typeof chooseFields>,
  hasRows: boolean,
): CreditKey[] {
  return [
    ...(input.prognostic ? ['survival' as const] : []),
    ...(input.tumor_protein ? ['tumor_vs_normal' as const] : []),
    ...(hasRows
      ? [
          ...[...classes, ...places].map(({ source }) => source),
          'subcellular' as const,
          'protein_classes' as const,
        ]
      : []),
  ];
}
