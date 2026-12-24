/**
 * @fileoverview The output of `hpa_get_expression`.
 * @module mcp-server/tools/expression/expression-output
 */

import { z } from '@cyanheads/mcp-ts-core';
import {
  geneIdentityFields,
  nextOffsetField,
  pageUrlField,
  stainingLevelField,
  unresolvedFields,
  valueSourceField,
} from '@/mcp-server/shared/schemas.js';

const valueSchema = z
  .object({
    name: z.string().describe('Tissue, cell type, or cell line.'),
    value: z.number().describe("In the source's unit."),
    group: z.string().optional().describe('Cell lines only: the cancer group of the line.'),
  })
  .describe('One measured name.');

const stainingFields = {
  structure: z
    .string()
    .optional()
    .describe('Part of the cell type the level is for, such as Microvilli.'),
  sample: z
    .number()
    .optional()
    .describe('1 or 2 where HPA read two samples of the tissue. They are separate readings.'),
  level: stainingLevelField
    .optional()
    .describe('Staining level: not_detected, low, medium, high. Absent when note stands instead.'),
  note: z.string().optional().describe("HPA's reading where it is not a level."),
};

const stainingSchema = z
  .object({
    tissue: z.string().describe('Stained tissue.'),
    cell_type: z.string().describe('Cell type in the tissue.'),
    ...stainingFields,
  })
  .describe('One assessed cell type of one tissue.');

const focusSchema = z
  .object({
    name: z
      .string()
      .describe(
        'Focus name as the source spells it. In staining, the tissue, with one row for each assessed cell type.',
      ),
    measured: z.boolean().describe('False when HPA has no value here, which never means zero.'),
    value: z
      .number()
      .optional()
      .describe("In the source's unit. For a group such as Brain, the highest of its members."),
    highest_member: z
      .string()
      .optional()
      .describe('Groups only: the member the value is from, such as cerebellum for Brain.'),
    rank: z
      .number()
      .optional()
      .describe(
        "One more than the number of names with a higher value, over the whole list, a group's own members left out. Absent when every value is 0.",
      ),
    next_name: z
      .string()
      .optional()
      .describe(
        'The highest of all other names, for a group those outside it. Absent when no other was measured.',
      ),
    next_value: z.number().optional().describe('Value of next_name.'),
    fold_over_next: z
      .number()
      .optional()
      .describe(
        'value divided by next_value, under 1 when next_name is higher. Absent when next_value is 0, which is as specific as a value gets, or when there is no next_name.',
      ),
    cell_type: z.string().optional().describe('Staining only: cell type in the tissue.'),
    ...stainingFields,
    as_strong_elsewhere: z
      .number()
      .optional()
      .describe(
        'Staining only: entries in other tissues at this level or higher. Absent when nothing was detected here.',
      ),
  })
  .describe('One focus name.');

const geneValuesSchema = z
  .object({
    symbol: geneIdentityFields.symbol,
    ensembl_id: geneIdentityFields.ensembl_id,
    class: z
      .string()
      .optional()
      .describe("HPA's specificity class in this source, such as Tissue enriched."),
    distribution: z
      .string()
      .optional()
      .describe('How many names the gene is detected in, such as Detected in some.'),
    specificity_score: z
      .number()
      .optional()
      .describe(
        'Fold between the enriched name or group and the next. Enriched and group enriched only.',
      ),
    tau: z
      .number()
      .optional()
      .describe('0 is the same everywhere, 1 is one name only. Absent when not detected.'),
    elevated_in: z
      .array(z.string())
      .optional()
      .describe("Names of HPA's class list the gene is elevated in, which can be tissue groups."),
    reliability: z
      .string()
      .optional()
      .describe("Staining only: HPA's score for the antibodies, from Enhanced to Uncertain."),
    measured_in: z
      .number()
      .describe('Names with a value, of names_total. The rest were not measured.'),
    detected_in: z
      .number()
      .optional()
      .describe('RNA only: names with a value at or above detection_cutoff.'),
    values: z
      .array(valueSchema)
      .optional()
      .describe('Measured names, highest first, one page. Every source but tissue_protein_ihc.'),
    staining: z
      .array(stainingSchema)
      .optional()
      .describe('Assessed cell types, strongest first, one page. tissue_protein_ihc only.'),
    focus: z
      .array(focusSchema)
      .optional()
      .describe('The focus names this source has, whatever the page. Absent when it has none.'),
  })
  .describe('One gene in this source.');

const sourceSchema = z
  .object({
    source: valueSourceField,
    unit: z.string().describe('Unit of every value in this block.'),
    names_total: z
      .number()
      .describe('Names the source covers. In staining, pairs of a tissue and a cell type.'),
    detection_cutoff: z
      .number()
      .optional()
      .describe('RNA only: a value below this counts as not detected.'),
    comparability: z.string().describe('What the values may be compared with.'),
    genes: z.array(geneValuesSchema).describe('Genes in the order asked.'),
  })
  .describe('One source.');

const geneSchema = z
  .object({
    ...geneIdentityFields,
    secretome_location: z
      .string()
      .optional()
      .describe(
        'Where HPA places a secreted protein. Not read when every source is one of the three separate RNA datasets.',
      ),
    page_url: pageUrlField,
  })
  .describe('One gene.');

const focusMissSchema = z
  .object({
    source: valueSourceField,
    name: z.string().describe('Focus name as asked.'),
    use_instead: z
      .string()
      .optional()
      .describe('What this source holds in its place, to pass in focus.'),
    note: z
      .string()
      .optional()
      .describe('How this source splits or pools it, with the names to pass in focus.'),
  })
  .describe('One focus name one source lacks.');

const unavailableSchema = z
  .object({
    source: valueSourceField,
    reason: z.string().describe('Such as upstream_unavailable or data_loading.'),
    retry_after: z.number().optional().describe('Seconds to wait before asking again.'),
  })
  .describe('One source.');

export const expressionOutput = z.object({
  sources: z.array(sourceSchema).describe('One block for each source that was read.'),
  genes: z.array(geneSchema).describe('The genes that were read.'),
  deferred: z
    .array(z.string())
    .describe(
      'Ensembl IDs of resolved genes past the 50-gene per-call cap that were not read. Pass them in genes to continue.',
    ),
  next_offset: nextOffsetField.describe(
    'Offset of the next page of names. Absent when every list has ended.',
  ),
  focus_not_in_source: z
    .array(focusMissSchema)
    .describe('Focus names that a source of this answer has no entry for.'),
  sources_unavailable: z
    .array(unavailableSchema)
    .describe('Sources that could not be read this time. The others are complete.'),
  ...unresolvedFields,
  caveats: z.array(z.string()).describe('What to keep in mind when reading this answer.'),
});

export type ExpressionOutput = z.output<typeof expressionOutput>;
export type SourceBlock = ExpressionOutput['sources'][number];
export type GeneValues = SourceBlock['genes'][number];
export type FocusRow = NonNullable<GeneValues['focus']>[number];
