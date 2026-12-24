/**
 * @fileoverview The output of `hpa_search_disease_proteins`, and one row of it.
 * @module mcp-server/tools/disease/disease-output
 */

import { z } from '@cyanheads/mcp-ts-core';
import { genePageUrl } from '@/mcp-server/shared/credits.js';
import {
  geneIdentity,
  geneIdentityFields,
  nextOffsetField,
  pageUrlField,
  unresolvedFields,
} from '@/mcp-server/shared/schemas.js';
import {
  DISEASE_CONTROLS,
  type DiseaseRow,
  OLINK_PANELS,
  PLASMA_PLATFORMS,
} from '@/services/index/types.js';
import type { GeneResolution, Snapshot } from '@/services/vocabulary/types.js';
import { given } from '@/utils/given.js';

const controlField = z
  .enum(DISEASE_CONTROLS)
  .describe(
    'Who the disease was compared with: healthy people, other diseases of its class, or all other diseases.',
  );
const platformField = z.enum(PLASMA_PLATFORMS).describe('How the protein was measured.');
const panelField = z
  .enum(OLINK_PANELS)
  .optional()
  .describe(
    'Olink panel from the assay ID: Explore 1536 (OID2) or Explore HT (OID4). Absent for SomaScan and other Olink prefixes.',
  );

const rowSchema = z
  .object({
    ...geneIdentityFields,
    disease: z.string().describe('Disease or condition.'),
    disease_class: z
      .string()
      .describe("HPA's group for it, such as Cancer. Pregnancy and longevity are under Healthy."),
    control: controlField,
    platform: platformField,
    panel: panelField,
    assay_id: z
      .string()
      .describe('Olink or SomaScan ID. A protein can have several assays, each with its own row.'),
    log2_fold_change: z
      .number()
      .describe(
        'Disease over control. Above 0 is higher in the disease. Compare inside one platform and Olink panel.',
      ),
    adjusted_p: z.number().describe('Adjusted p-value.'),
    adjusted_p_text: z.string().describe('The adjusted p-value as HPA wrote it.'),
    model_importance: z
      .number()
      .optional()
      .describe(
        "Mean importance of the protein in HPA's model for the disease, 0 to 100. Absent when none was published. Explore HT and SomaScan models compared each disease against healthy controls, though the file labels their rows all_other.",
      ),
    model_selected_in: z
      .number()
      .optional()
      .describe(
        "How many of HPA's model runs chose the protein (out of model_runs). Absent when none was published. Explore HT and SomaScan models compared each disease against healthy controls, though the file labels their rows all_other.",
      ),
    model_runs: z
      .number()
      .optional()
      .describe(
        'Total training runs of the model that produced model_selected_in (100 for Explore 1536, 10 for Explore HT and SomaScan). Absent when model_selected_in is absent or the Olink prefix is unknown.',
      ),
    page_url: pageUrlField.describe("The gene's blood page in this HPA release, to cite."),
  })
  .describe('One assay in one disease.');

export const diseaseOutput = z.object({
  rows: z
    .array(rowSchema)
    .describe(
      'One page: Olink Explore 1536, Olink Explore HT, other Olink, then SomaScan, each by absolute fold change.',
    ),
  groups: z
    .array(
      z
        .object({
          control: controlField,
          platform: platformField,
          panel: panelField,
          total: z.number().describe('Rows of this group, over all pages.'),
        })
        .describe('One platform or Olink panel.'),
    )
    .describe('The platforms and Olink panels with rows, in the order of the rows.'),
  total: z.number().describe('Rows over all pages.'),
  next_offset: nextOffsetField,
  applied_control: controlField.describe(
    'The comparison every row is from, whether it was asked for or settled here.',
  ),
  deferred: z
    .array(z.string())
    .describe(
      'Ensembl IDs of resolved genes past the 100-gene per-call cap that were not read. Pass them in genes with control set to applied_control to continue.',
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
  const { ensemblId } = row;
  // The file and the snapshot are of one release, and it names the same genes in both.
  const gene = genes.get(ensemblId) ?? {
    ensemblId,
    symbol: ensemblId,
    antibodies: [],
    description: '',
    synonyms: [],
    uniprot: [],
  };
  return {
    ...geneIdentity(asked.genes.find((entry) => entry.gene === gene) ?? { gene, inputs: [] }),
    disease: row.disease,
    disease_class: row.diseaseClass,
    control: row.control,
    platform: row.platform,
    ...given({ panel: row.panel }),
    assay_id: row.assayId,
    log2_fold_change: row.log2FoldChange,
    adjusted_p: row.adjustedP,
    adjusted_p_text: row.adjustedPText,
    ...given({
      model_importance: row.modelImportance,
      model_selected_in: row.modelSelectedIn,
      model_runs: row.modelRuns,
    }),
    page_url: genePageUrl(release, gene, 'blood'),
  };
}
