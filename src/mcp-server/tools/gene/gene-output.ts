/**
 * @fileoverview The output of `hpa_get_gene`.
 * @module mcp-server/tools/gene/gene-output
 */

import { z } from '@cyanheads/mcp-ts-core';
import {
  classSourceField,
  geneIdentityFields,
  pageUrlField,
  unresolvedFields,
} from '@/mcp-server/shared/schemas.js';
import { VALIDATION_ASSAYS } from '@/services/atlas/types.js';

/** What a caller can ask for beyond the profile. */
export const GENE_SECTIONS = [
  'staining',
  'subcellular',
  'antibodies',
  'isoforms',
  'orthologs',
  'interactions',
] as const;
export type GeneSection = (typeof GENE_SECTIONS)[number];

/** HPA groups genes by similar expression once in each of these. */
export const CLUSTER_RESOURCES = ['tissue', 'brain', 'single_cell', 'blood', 'cell_line'] as const;
export type ClusterResource = (typeof CLUSTER_RESOURCES)[number];

const names = (description: string) => z.array(z.string()).describe(description);
const optionalText = (description: string) => z.string().optional().describe(description);
const optionalNumber = (description: string) => z.number().optional().describe(description);

const classSchema = z
  .object({
    source: classSourceField,
    among_neurons: z
      .boolean()
      .optional()
      .describe(
        'True for the second class HPA sets in brain_cell_type_rna, among neuron types alone.',
      ),
    class: z
      .string()
      .describe(
        "HPA's specificity class, such as Tissue enriched: at least four times any other name in this source's own list, not absent elsewhere.",
      ),
    distribution: optionalText('How many names the gene is detected in, such as Detected in some.'),
    score: optionalNumber(
      'Fold between the enriched name or group and the next. Enriched and group enriched only.',
    ),
    tau: optionalNumber(
      '0 is the same everywhere, 1 is one name only. Absent when not detected, and where HPA has none.',
    ),
    elevated: z
      .array(
        z
          .object({
            name: z
              .string()
              .describe("Name in the source's class list, which can be a group of tissues."),
            value: optionalNumber('Expression there, in unit.'),
            unit: z.string().describe('Unit of value. Never compare across sources.'),
          })
          .describe('One name the gene is elevated in.'),
      )
      .optional()
      .describe('Where the gene is elevated. Absent when nowhere.'),
  })
  .describe('The class in one source.');

const stainingSchema = z
  .object({
    summary: optionalText("HPA's sentence on staining in normal tissue."),
    reliability: optionalText("HPA's score for the staining, from enhanced to uncertain."),
    reliability_basis: optionalText('What the score rests on.'),
    cancer_summary: optionalText(
      "HPA's sentence on staining in tumors with one antibody. Others can differ: hpa_get_cancer_evidence has the counts of each.",
    ),
    cancer_summary_antibody_id: optionalText('The antibody cancer_summary is about.'),
  })
  .describe('Antibody staining of tissue. Empty when HPA reports none for the gene.');

const subcellularSchema = z
  .object({
    summary: optionalText("HPA's sentence on where the protein is."),
    locations: z
      .array(
        z
          .object({
            name: z.string().describe('Place in the cell.'),
            role: z.string().describe('main or additional.'),
            go_id: optionalText('Gene Ontology ID of the place.'),
          })
          .describe('One place.'),
      )
      .describe('Places by immunofluorescence. Empty when HPA has not located the protein.'),
  })
  .describe('Place in the cell.');

const antibodySchema = z
  .object({
    antibody_id: z.string().describe('HPA antibody ID. HPA made its own, and CAB were supplied.'),
    rrid: optionalText('Research Resource Identifier. Absent when HPA lists none.'),
    clonality: optionalText('pAb is polyclonal, mAb monoclonal.'),
    first_release: optionalText('HPA release the antibody first appeared in.'),
    validation: z
      .array(
        z
          .object({
            assay: z.enum(VALIDATION_ASSAYS).describe('What the antibody was tested in.'),
            verdict: z
              .string()
              .describe("HPA's verdict: enhanced, supported, approved, or uncertain."),
            basis: optionalText('Why, where HPA says so.'),
          })
          .describe('One verdict.'),
      )
      .describe('Verdicts by assay. An assay without one was not reported.'),
    cell_lines: z
      .array(
        z
          .object({
            name: z.string().describe('Cell line.'),
            locations: names('Where the antibody stained it. Empty when HPA saw it nowhere.'),
          })
          .describe('One cell line.'),
      )
      .describe('Cell lines stained by immunofluorescence.'),
    also_targets: names(
      'Other genes the same antibody detects, each to pass in genes: a symbol, or an Ensembl ID where two genes share it. Its results cannot tell them apart.',
    ),
  })
  .describe('One antibody.');

const isoformsSchema = z
  .object({
    transcripts: z
      .array(
        z
          .object({
            id: z.string().describe('Ensembl transcript ID.'),
            name: z.string().describe('Transcript name.'),
            dataset: z.enum(['hpa', 'gtex']).describe('Tissue RNA dataset the class was set in.'),
            class: optionalText("HPA's tissue specificity class of this transcript."),
          })
          .describe('One transcript in one dataset.'),
      )
      .describe('A transcript has a row for each dataset.'),
  })
  .describe('Transcripts and their tissue specificity.');

const orthologSchema = z
  .object({
    species: z.string().describe('Species.'),
    ensembl_id: z.string().describe('Ensembl gene ID in that species.'),
    identity_percent: optionalNumber('Sequence identity with the human protein.'),
    rank: optionalNumber("HPA's rank of the ortholog in its species, best first."),
  })
  .describe('One ortholog.');

const interactionsSchema = z
  .object({
    partners: z
      .array(
        z
          .object({
            symbol: optionalText('Gene symbol.'),
            ensembl_id: z.string().describe('Ensembl gene ID.'),
            datasets: names(
              'Datasets that hold the pair: intact, biogrid, bioplex, opencell, or rosettafold2ppi, which is a structure prediction and no experiment.',
            ),
          })
          .describe('One partner.'),
      )
      .describe('Partners in the most datasets first, then by symbol.'),
    total: z.number().describe('Partners in the consensus set.'),
    next_offset: optionalNumber(
      'Pass as partner_offset for the next page of partners. Absent on the last page.',
    ),
  })
  .describe(
    "Protein partners in HPA's consensus set, pairs that at least two datasets hold. A smaller set than partner_count.",
  );

const geneSchema = z
  .object({
    ...geneIdentityFields,
    synonyms: names('Other names of the gene.'),
    chromosome: optionalText('Chromosome.'),
    protein_classes: names("HPA's protein classes."),
    biological_processes: names('UniProt keywords. Empty when it has none.'),
    molecular_functions: names('UniProt keywords. Empty when it has none.'),
    disease_involvement: names('UniProt disease keywords. Empty when it has none.'),
    protein_evidence: optionalText('Best evidence that the protein exists.'),
    secretome_location: optionalText(
      'Where HPA places a protein it predicts to be secreted. Intracellular and membrane means it stays with the cell after all. Absent for one it never predicted to be secreted.',
    ),
    secretome_function: optionalText('What the protein does there, by HPA.'),
    blood_concentration: z
      .object({
        immunoassay_amount: optionalText('By immunoassay, in a readable unit, such as 42.5 g/L.'),
        immunoassay_pg_per_l: optionalNumber('The same in picograms per liter.'),
        mass_spec_amount: optionalText(
          'By mass spectrometry, in a readable unit, such as 72 ng/L. It can differ from the immunoassay many times over.',
        ),
        mass_spec_pg_per_l: optionalNumber('The same in picograms per liter.'),
      })
      .optional()
      .describe('Published level in blood. Absent when HPA lists none.'),
    main_locations: names('Main places in the cell. Empty when HPA has not located the protein.'),
    additional_locations: names('Further places in the cell.'),
    location_reliability: optionalText(
      'How well the places are supported: Enhanced, Supported, Approved, or Uncertain.',
    ),
    staining_reliability: optionalText(
      'How well the tissue staining is supported, on the same scale. Absent when not stained.',
    ),
    antibody_ids: names('Antibodies HPA used for the gene. Empty when it has none.'),
    clusters: z
      .array(
        z
          .object({
            resource: z
              .enum(CLUSTER_RESOURCES)
              .describe('Expression data the genes were grouped by.'),
            cluster: z
              .string()
              .describe(
                'Number of the group, then where its genes are expressed and what they do.',
              ),
            search: optionalText(
              'Pass as advanced_query to hpa_search_genes to list every gene in this cluster. Absent when HPA does not list this cluster in its search form.',
            ),
          })
          .describe('One group.'),
      )
      .describe(
        'Groups of genes with similar expression that this one is in. Pass search as advanced_query to hpa_search_genes to list cluster members.',
      ),
    classes: z
      .array(classSchema)
      .describe(
        'Specificity classes. Each is relative to its own list, so sources can differ. A source HPA has no class in is left out.',
      ),
    partner_count: optionalNumber(
      'Partners in any interaction dataset HPA collects. A wider set than the interactions section lists.',
    ),
    page_url: pageUrlField,
    staining: stainingSchema.optional(),
    subcellular: subcellularSchema.optional(),
    antibodies: z
      .array(antibodySchema)
      .optional()
      .describe('The evidence behind staining and locations. Empty when HPA has no antibody.'),
    isoforms: isoformsSchema.optional(),
    orthologs: z
      .array(orthologSchema)
      .optional()
      .describe('Counterparts in other species. Empty when HPA lists none.'),
    interactions: interactionsSchema.optional(),
  })
  .describe('One gene. A section stands here only when it was asked for and could be read.');

export const geneOutput = z.object({
  genes: z.array(geneSchema).describe('The genes in the order asked.'),
  deferred: names(
    'Ensembl IDs of genes past the first five whose sections were not read, and any resolved genes past the 20-gene per-call cap that were not read. Pass them in genes to continue.',
  ),
  sections_unavailable: z
    .array(
      z
        .object({
          ensembl_id: z.string().describe('The gene.'),
          section: z.enum(GENE_SECTIONS).describe('The section that is missing.'),
          reason: z.string().describe('Such as upstream_unavailable or data_loading.'),
          retry_after: optionalNumber('Seconds to wait before asking again.'),
        })
        .describe('One section of one gene.'),
    )
    .describe('Sections that could not be read this time. The rest is complete.'),
  ...unresolvedFields,
});

export type GeneOutput = z.output<typeof geneOutput>;
export type GeneProfile = GeneOutput['genes'][number];
export type SectionFailure = GeneOutput['sections_unavailable'][number];
