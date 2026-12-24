/**
 * @fileoverview What HPA's labels mean, whose terms its data carries, and where
 * its own downloads are, in plain words. The sources are HPA's method, licence, and
 * download pages, release 26.0.
 * @module services/vocabulary/label-text
 */

/** One entry of a reference topic that explains instead of listing accepted names. */
export interface LabelText {
  readonly description: string;
  readonly url?: string;
  readonly value: string;
}

export const CLASSIFICATION_RULES: readonly LabelText[] = [
  {
    value: 'enriched',
    description:
      'At least four times higher in one name than in any other. It does not mean absent elsewhere.',
  },
  {
    value: 'group enriched',
    description:
      'At least four times higher in a group than in any name outside it. A group is 2 to 5 tissues or cell type groups, 2 to 15 single-cell types, or 2 to 10 immune cells.',
  },
  {
    value: 'enhanced',
    description:
      'At least four times the mean of all names in one or several of them, and at least twice the mean of the next three.',
  },
  {
    value: 'low specificity',
    description: 'Detected in at least one name and elevated in none.',
  },
  {
    value: 'not detected',
    description:
      'Below the detection cutoff everywhere. The cutoff is 1 in every RNA source, in nTPM or nCPM.',
  },
  {
    value: 'elevated',
    description: 'Any of enriched, group enriched, and enhanced.',
  },
  {
    value: 'distribution',
    description:
      'How widely a gene is detected, whatever its class: in a single name, in some (more than one, under a third), in many (a third or more), or in all.',
  },
  {
    value: 'specificity score',
    description:
      'For an enriched or group enriched gene, how many times higher it is than the next name outside the group.',
  },
  {
    value: 'tau',
    description:
      'How uneven expression is over all names of a source, from 0 (the same everywhere) to 1 (in one name only).',
  },
];

export const RELIABILITY_LABELS: readonly LabelText[] = [
  {
    value: 'Enhanced (staining)',
    description:
      'At least one antibody passed validation against RNA data or against an independent antibody to another part of the protein.',
  },
  {
    value: 'Supported (staining)',
    description:
      'Staining agrees with RNA data or with a second antibody, and with the literature where there is any, but falls short of enhanced validation.',
  },
  {
    value: 'Approved (staining)',
    description:
      'The evidence is mixed: staining, RNA data, and the literature agree only in part.',
  },
  {
    value: 'Uncertain (staining)',
    description:
      'Staining disagrees with RNA data or the literature, or only antibodies that detect several genes exist.',
  },
  {
    value: 'Enhanced (location)',
    description:
      'At least one antibody passed enhanced validation for immunofluorescence, such as by silencing the gene or by an independent antibody.',
  },
  {
    value: 'Supported (location)',
    description: 'The location agrees with experimental evidence recorded in UniProt.',
  },
  {
    value: 'Approved (location)',
    description:
      'UniProt has no experimental evidence on the location, or evidence that agrees only in part.',
  },
  {
    value: 'Uncertain (location)',
    description: 'The location disagrees with experimental evidence recorded in UniProt.',
  },
];

const LICENCE_PAGE = 'https://www.proteinatlas.org/about/licence';

export const LICENCES: readonly LabelText[] = [
  {
    value: 'Human Protein Atlas',
    description:
      'CC BY 4.0. Cite the atlas, the publication named in credit, and the page of the gene, picture, or data used.',
    url: LICENCE_PAGE,
  },
  { value: 'UniProt', description: 'CC BY 4.0. Accessions, keywords, and some protein classes.' },
  {
    value: 'GTEx',
    description: "GTEx's own terms. Part of tissue_rna, and all of tissue_rna_gtex.",
  },
  { value: 'FANTOM5', description: 'CC BY 4.0. tissue_rna_fantom.' },
  { value: 'TCGA', description: "TCGA's own terms. Survival results and cancer_rna." },
  { value: 'CPTAC', description: 'CC BY 4.0. Tumor against normal protein levels.' },
  {
    value: 'Tabula Sapiens',
    description: 'Its own data policy. Part of the single-cell data behind cell_type_rna.',
  },
  { value: 'DepMap', description: "DepMap's own terms. Part of cell_line_rna." },
  {
    value: 'IntAct, BioPlex, OpenCell',
    description: 'Their own terms. Protein partners, named for each pair.',
  },
  { value: 'BioGRID', description: 'MIT. Protein partners.' },
  { value: 'IUPHAR', description: 'CC BY-SA 4.0. Some protein classes.' },
  { value: 'TCDB', description: 'CC BY-SA 3.0. Some protein classes.' },
  { value: 'TFClass', description: "TFClass's own terms. Some protein classes." },
];

const SITE = 'https://www.proteinatlas.org';
const DOWNLOAD_PAGE = `${SITE}/about/download`;
const tsv = (file: string) => `${SITE}/download/tsv/${file}.tsv.zip`;

export const BULK_FILES: readonly LabelText[] = [
  {
    value: 'All downloads',
    description: "HPA's page of every data file, with the genes and samples each one covers.",
    url: DOWNLOAD_PAGE,
  },
  {
    value: 'proteinatlas.tsv.zip',
    description: 'One row per gene with its classes, locations, reliability, and elevated values.',
    url: `${SITE}/download/proteinatlas.tsv.zip`,
  },
  {
    value: 'proteinatlas.json.gz',
    description: 'The same table as JSON.',
    url: `${SITE}/download/proteinatlas.json.gz`,
  },
  {
    value: 'proteinatlas.xml.gz',
    description: 'Every gene record in full, with staining readings and picture addresses.',
    url: `${SITE}/download/proteinatlas.xml.gz`,
  },
  {
    value: 'rna_tissue_hpa.tsv.zip',
    description: "RNA in 40 tissues, HPA's own dataset.",
    url: tsv('rna_tissue_hpa'),
  },
  {
    value: 'rna_tissue_gtex.tsv.zip',
    description: 'RNA in 28 tissue groups, from GTEx.',
    url: tsv('rna_tissue_gtex'),
  },
  {
    value: 'rna_tissue_fantom.tsv.zip',
    description: 'RNA in 46 tissues, from FANTOM5.',
    url: tsv('rna_tissue_fantom'),
  },
  {
    value: 'cancer_data.tsv.zip',
    description: 'Tumor staining, in patients per level for each gene and cancer.',
    url: tsv('cancer_data'),
  },
  {
    value: 'cancer_cptac.tsv.zip',
    description: 'Protein in tumor against normal tissue, from CPTAC.',
    url: tsv('cancer_cptac'),
  },
  {
    value: 'interaction_consensus.tsv.zip',
    description: "Protein partners in HPA's consensus set, with the datasets behind each pair.",
    url: tsv('interaction_consensus'),
  },
  {
    value: 'blood_pea_disease_de.tsv.zip',
    description: 'Plasma protein changes in 72 diseases, by Olink and SomaScan.',
    url: tsv('blood_pea_disease_de'),
  },
  {
    value: 'rna_cell_lines.tsv.zip',
    description:
      'Metadata for 1,206 cell lines: cancer group, subtype, primary/metastasis origin, patient, collection site, and Cellosaurus ID.',
    url: tsv('rna_cell_lines'),
  },
  {
    value: 'rna_cell_line_tcga_comparison.tsv.zip',
    description:
      'Cell line similarity to 26 TCGA primary tumor cohorts: rank, normalized enrichment score, and Spearman correlation.',
    url: tsv('rna_cell_line_tcga_comparison'),
  },
];
