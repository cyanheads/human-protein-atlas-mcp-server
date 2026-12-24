/**
 * @fileoverview The output of `hpa_search_disease_proteins`, and one row of it.
 * @module mcp-server/tools/disease/disease-output
 */

import { z } from '@cyanheads/mcp-ts-core';
import { genePageUrl } from '@/mcp-server/shared/credits.js';
import {
  geneIdentityFields,
  nextOffsetField,
  pageUrlField,
  unresolvedFields,
} from '@/mcp-server/shared/schemas.js';
import { given } from '@/services/atlas/record-xml.js';
import { DISEASE_CONTROLS, type DiseaseRow, PLASMA_PLATFORMS } from '@/services/index/types.js';
import type { GeneResolution, Snapshot } from '@/services/vocabulary/types.js';

const controlField = z
  .enum(DISEASE_CONTROLS)
  .describe(
    'Who the disease was compared with: healthy people, other diseases of its class, or all other diseases.',
  );
const platformField = z.enum(PLASMA_PLATFORMS).describe('How the protein was measured.');

const rowSchema = z
  .object({
    ...geneIdentityFields,
    disease: z.string().describe('Disease or condition.'),
    disease_class: z
      .string()
      .describe("HPA's group for it, such as Cancer. Pregnancy and longevity are under Healthy."),
    control: controlField,
    platform: platformField,
    assay_id: z
      .string()
      .describe('Olink or SomaScan ID. A protein can have several assays, each with its own row.'),
    log2_fold_change: z
      .number()
      .describe(
        'Disease over control. Above 0 is higher in the disease. Compare inside a platform.',
      ),
    adjusted_p: z.number().describe('Adjusted p-value.'),
    adjusted_p_text: z.string().describe('The adjusted p-value as HPA wrote it.'),
    model_importance: z
      .number()
      .optional()
      .describe(
        "Mean importance of the protein in HPA's model for the disease, 0 to 100. Absent when none was published.",
      ),
    model_selected_in: z
      .number()
      .optional()
      .describe(
        "How many of the model's 100 training runs chose the protein. Absent when none was published.",
      ),
    page_url: pageUrlField.describe("The gene's blood page in this HPA release, to cite."),
  })
  .describe('One assay in one disease.');

export const diseaseOutput = z.object({
  rows: z
    .array(rowSchema)
    .describe('One page: Olink first, then SomaScan, each by absolute fold change.'),
  groups: z
    .array(
      z
        .object({
          control: controlField,
          platform: platformField,
          total: z.number().describe('Rows of this platform, over all pages.'),
        })
        .describe('One platform.'),
    )
    .describe('The platforms with rows, in the order of the rows.'),
  total: z.number().describe('Rows over all pages.'),
  next_offset: nextOffsetField,
  applied_control: controlField.describe(
    'The comparison every row is from, whether it was asked for or settled here.',
  ),
  ...unresolvedFields,
});

export type DiseaseOutput = z.output<typeof diseaseOutput>;

/** @param asked The genes of the request, for the names that led to each. */
export function describeRow(
  { genes, release }: Snapshot,
  asked: GeneResolution,
  row: DiseaseRow,
): DiseaseOutput['rows'][number] {
  const gene = genes.get(row.ensemblId);
  const inputs = asked.genes.find((entry) => entry.gene === gene)?.inputs;
  // The file and the snapshot are of one release, and it names the same genes in both.
  const symbol = gene?.symbol ?? row.ensemblId;
  return {
    symbol,
    ensembl_id: row.ensemblId,
    uniprot: [...(gene?.uniprot ?? [])],
    ...given({ inputs: inputs && [...inputs] }),
    disease: row.disease,
    disease_class: row.diseaseClass,
    control: row.control,
    platform: row.platform,
    assay_id: row.assayId,
    log2_fold_change: row.log2FoldChange,
    adjusted_p: row.adjustedP,
    adjusted_p_text: row.adjustedPText,
    ...given({ model_importance: row.modelImportance, model_selected_in: row.modelSelectedIn }),
    page_url: genePageUrl(release, { ensemblId: row.ensemblId, symbol }, 'blood'),
  };
}
