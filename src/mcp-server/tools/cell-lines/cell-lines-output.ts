/**
 * @fileoverview Output schema and row builders for `hpa_find_cell_lines`.
 * @module mcp-server/tools/cell-lines/cell-lines-output
 */

import { z } from '@cyanheads/mcp-ts-core';
import {
  geneIdentityFields,
  nextOffsetField,
  pageUrlField,
  unresolvedFields,
} from '@/mcp-server/shared/schemas.js';
import type { RankedCellLine } from '@/services/cell-lines/find-cell-lines.js';
import { tcgaStudyName } from '@/services/cell-lines/tcga-studies.js';
import { given } from '@/utils/given.js';

const optionalText = (description: string) => z.string().optional().describe(description);

const tcgaStudySchema = z
  .object({
    code: z.string().describe('TCGA study code, such as PAAD or BRCA.'),
    name: z.string().describe('Full TCGA study name, such as Pancreatic Adenocarcinoma.'),
  })
  .describe('One TCGA primary tumor study.');

const comparisonSchema = z
  .object({
    tcga_code: z.string().describe('TCGA study code, such as PAAD or BRCA.'),
    tcga_name: z.string().describe('Full TCGA study name, such as Pancreatic Adenocarcinoma.'),
    rank: z.number().describe('Tumor-similarity rank within this TCGA study (1 is closest).'),
    enrichment_score: z
      .number()
      .describe('Normalized enrichment score against the TCGA primary tumor cohort.'),
    correlation: z.number().describe('Spearman correlation with the TCGA primary tumor cohort.'),
  })
  .describe('Tumor similarity of one cell line against one TCGA cancer cohort.');

const expressionReadingSchema = z
  .object({
    symbol: z.string().describe('Gene symbol.'),
    ensembl_id: z.string().describe('Ensembl gene ID.'),
    ntpm: z
      .number()
      .describe('RNA expression in this cell line, in nTPM. Unmeasured genes are omitted.'),
  })
  .describe('Measured RNA expression of one gene in this cell line.');

const cellLineRowSchema = z
  .object({
    cell_line: z.string().describe('Cell line name as HPA publishes it.'),
    cancer_cell_line: z
      .boolean()
      .describe('Whether HPA classifies this line as a cancer cell line.'),
    primary_disease: z.string().describe('HPA cell-line cancer group.'),
    disease_subtype: optionalText('Disease subtype. Omitted when HPA leaves it blank.'),
    primary_or_metastasis: optionalText(
      'Primary or Metastasis origin. Omitted when HPA leaves it blank.',
    ),
    patient: optionalText('Patient sex and/or age as HPA publishes it. Omitted when blank.'),
    sample_collection_site: optionalText(
      'Anatomical sample collection site as HPA publishes it. Omitted when blank.',
    ),
    cellosaurus_id: optionalText('Cellosaurus accession (CVCL_*). Omitted when blank.'),
    comparisons: z
      .array(comparisonSchema)
      .describe(
        'TCGA tumor-similarity comparisons for this cell line (0 to 3). Empty when HPA publishes none for this line.',
      ),
    expression: z
      .array(expressionReadingSchema)
      .optional()
      .describe(
        'Measured RNA expression (nTPM) for the requested genes in this cell line. Omitted when no genes were read; unmeasured genes are omitted from the list.',
      ),
  })
  .describe('One cell line with metadata, TCGA tumor comparisons, and optional gene expression.');

export const cellLinesOutput = z.object({
  cancer: z.string().describe('Matched HPA cell-line cancer group.'),
  compared_to: tcgaStudySchema
    .optional()
    .describe(
      'Active TCGA tumor study used for rank sorting, whether requested in compare_to or chosen by default. Omitted for uncompared groups.',
    ),
  available_comparisons: z
    .array(tcgaStudySchema)
    .describe(
      'TCGA tumor studies covering lines in this cancer group. Empty for uncompared groups.',
    ),
  cell_lines: z.array(cellLineRowSchema).describe('One page of cell lines in this group.'),
  total: z.number().describe('Cell lines in this group across all pages.'),
  next_offset: nextOffsetField,
  genes: z
    .array(
      z
        .object({
          ...geneIdentityFields,
          page_url: pageUrlField.describe(
            "The gene's cell-line page in this HPA release, to cite.",
          ),
        })
        .describe('One resolved gene whose expression was read.'),
    )
    .describe(
      'Resolved genes read for expression (up to 10). Empty when no genes were requested or none resolved.',
    ),
  deferred: z
    .array(z.string())
    .describe(
      'Ensembl IDs of resolved genes past the 10-gene per-call cap. Repeat the call with these IDs to read their expression.',
    ),
  comparability: optionalText(
    'How to compare nTPM values. Present when gene expression values are returned.',
  ),
  ...unresolvedFields,
});

export type CellLinesOutput = z.output<typeof cellLinesOutput>;

/** Maps one ranked cell line to the tool's output row shape, keeping blank metadata omitted. */
export const describeCellLine = ({
  comparisons,
  entry,
  expression,
}: RankedCellLine): CellLinesOutput['cell_lines'][number] => ({
  cell_line: entry.cellLine,
  cancer_cell_line: entry.cancerCellLine,
  primary_disease: entry.primaryDisease,
  ...given({
    disease_subtype: entry.diseaseSubtype,
    primary_or_metastasis: entry.primaryOrMetastasis,
    patient: entry.patient,
    sample_collection_site: entry.sampleCollectionSite,
    cellosaurus_id: entry.cellosaurusId,
  }),
  comparisons: comparisons.map((comp) => ({
    tcga_code: comp.tcgaCode,
    tcga_name: tcgaStudyName(comp.tcgaCode),
    rank: comp.rank,
    enrichment_score: comp.enrichmentScore,
    correlation: comp.correlation,
  })),
  ...(expression !== undefined && {
    expression: expression.map(({ gene, ntpm }) => ({
      symbol: gene.symbol,
      ensembl_id: gene.ensemblId,
      ntpm,
    })),
  }),
});
