/**
 * @fileoverview The output of `hpa_search_genes`.
 * @module mcp-server/tools/search/search-output
 */

import { z } from '@cyanheads/mcp-ts-core';
import {
  classSourceField,
  geneIdentityFields,
  nextOffsetField,
  pageUrlField,
  stainingLevelField,
  unresolvedFields,
  valueSourceField,
} from '@/mcp-server/shared/schemas.js';
import { survivalResultSchema } from '@/mcp-server/shared/survival.js';
import { tumorChangeSchema } from '@/mcp-server/shared/tumor-changes.js';

const classSchema = z
  .object({
    source: classSourceField,
    among_neurons: z
      .boolean()
      .optional()
      .describe(
        'True when the class was set among the neurons of this source alone, which is where the filter looked.',
      ),
    class: z.string().describe("HPA's specificity class, such as Tissue enriched."),
    score: z
      .number()
      .optional()
      .describe(
        'Fold between the enriched name or group and the next. Enriched and group enriched only.',
      ),
    elevated_in: z
      .array(z.string())
      .optional()
      .describe("Names of HPA's class list the gene is elevated in, which can be tissue groups."),
  })
  .describe('The class in one source.');

const placeValueSchema = z
  .object({
    source: valueSourceField,
    name: z
      .string()
      .describe('Place a filter named. A group such as Intestine has the highest of its members.'),
    value: z
      .number()
      .optional()
      .describe(
        'In unit. Absent for tissue_protein_ihc, which has level instead, and when HPA did not measure the gene here, which never means zero.',
      ),
    level: stainingLevelField
      .optional()
      .describe(
        "tissue_protein_ihc only: the strongest of the tissue's cell types. Absent when not assessed.",
      ),
    unit: z.string().describe('Unit of value. Compare genes at one place, never two sources.'),
  })
  .describe('One place.');

const geneSchema = z
  .object({
    ...geneIdentityFields,
    inputs: geneIdentityFields.inputs.describe(
      'Entries of genes this row answers. Absent when that is the symbol itself.',
    ),
    protein_classes: z.array(z.string()).describe("HPA's protein classes."),
    classes: z
      .array(classSchema)
      .describe('Specificity classes. A source without one for this gene is left out.'),
    values: z
      .array(placeValueSchema)
      .describe('One entry for each place named in elevated_in and value_limits.'),
    survival: z
      .array(survivalResultSchema)
      .optional()
      .describe(
        'Only with the prognostic filter: the survival results in each cancer it searched, unprognostic ones included. A cohort HPA has no result for is left out.',
      ),
    tumor_protein: z
      .array(tumorChangeSchema)
      .optional()
      .describe(
        'Only with the tumor_protein filter: protein in tumor against normal tissue in each cancer it searched, changes too small or too uncertain for the filter included. A cancer the protein was not measured in is left out. Absent, with a notice, when the values could not be read.',
      ),
    main_locations: z
      .array(z.string())
      .optional()
      .describe('Main places in the cell by immunofluorescence. Absent when not located.'),
    additional_locations: z.array(z.string()).optional().describe('Further places in the cell.'),
    location_reliability: z
      .string()
      .optional()
      .describe('How well the locations are supported, from Enhanced to Uncertain.'),
    secretome_location: z
      .string()
      .optional()
      .describe(
        'Where HPA places a protein it predicts to be secreted. Intracellular and membrane means it stays with the cell after all. Absent for one it never predicted to be secreted.',
      ),
    predicted_membrane: z
      .boolean()
      .describe(
        'Sequence-based prediction that the protein is in a membrane, not always the cell surface.',
      ),
    stained_plasma_membrane: z
      .boolean()
      .optional()
      .describe(
        'Whether immunofluorescence found the protein at the plasma membrane. Absent when it was not located, which is not a no.',
      ),
    page_url: pageUrlField,
  })
  .describe('One gene.');

export const searchOutput = z.object({
  genes: z.array(geneSchema).describe('One page of the genes that meet every filter.'),
  total: z.number().describe('Genes that meet every filter.'),
  next_offset: nextOffsetField,
  unmeasured_excluded: z
    .number()
    .optional()
    .describe(
      'Genes that met the other filters and were left out because a value limit names a place HPA did not measure them in. Their value there is unknown.',
    ),
  filter_counts: z
    .array(
      z
        .object({
          filter: z.string().describe('The filter as it ran.'),
          count: z.number().describe('Genes it matches alone.'),
        })
        .describe('One filter.'),
    )
    .optional()
    .describe('Only when nothing matched: what each filter matches alone.'),
  ...unresolvedFields,
});

export type SearchOutput = z.output<typeof searchOutput>;
export type GeneRow = SearchOutput['genes'][number];
