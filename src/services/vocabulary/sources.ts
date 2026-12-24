/**
 * @fileoverview The expression sources: what each measures, its unit, and the HPA
 * columns and search fields behind it. Every list of accepted sources in a tool
 * input is one of the tuples here.
 * @module services/vocabulary/sources
 */

/** Sources whose values come from the search API. */
export const LIVE_SOURCES = [
  'tissue_rna',
  'cell_type_rna',
  'brain_region_rna',
  'brain_cell_type_rna',
  'immune_cell_rna',
  'cell_line_rna',
  'tissue_protein_ms',
  'cell_type_protein_ms',
  'tissue_protein_ihc',
] as const;
export type LiveSource = (typeof LIVE_SOURCES)[number];

/** The datasets `tissue_rna` combines, read from data files. */
export const FILE_SOURCES = ['tissue_rna_hpa', 'tissue_rna_gtex', 'tissue_rna_fantom'] as const;
export type FileSource = (typeof FILE_SOURCES)[number];

/** Sources that hold values. */
export const VALUE_SOURCES = [
  'tissue_rna',
  'tissue_rna_hpa',
  'tissue_rna_gtex',
  'tissue_rna_fantom',
  'cell_type_rna',
  'brain_region_rna',
  'brain_cell_type_rna',
  'immune_cell_rna',
  'cell_line_rna',
  'tissue_protein_ms',
  'cell_type_protein_ms',
  'tissue_protein_ihc',
] as const satisfies readonly (LiveSource | FileSource)[];
export type ValueSource = (typeof VALUE_SOURCES)[number];

/** Sources a value limit accepts. Staining takes levels, the rest take numbers. */
export const LIMIT_SOURCES = [
  'tissue_rna',
  'cell_type_rna',
  'brain_region_rna',
  'brain_cell_type_rna',
  'immune_cell_rna',
  'tissue_protein_ms',
  'cell_type_protein_ms',
  'tissue_protein_ihc',
] as const satisfies readonly LiveSource[];
export type LimitSource = (typeof LIMIT_SOURCES)[number];

/** Sources with a specificity class. The last three have classes and no values. */
export const CLASS_SOURCES = [
  'tissue_rna',
  'cell_type_rna',
  'brain_region_rna',
  'brain_cell_type_rna',
  'immune_cell_rna',
  'cell_line_rna',
  'tissue_protein_ms',
  'cell_type_protein_ms',
  'cell_type_group_rna',
  'immune_lineage_rna',
  'cancer_rna',
] as const;
export type ClassSource = (typeof CLASS_SOURCES)[number];

export type Source = ValueSource | ClassSource;

/** Every source once: those with values, then those with classes alone. */
export const ALL_SOURCES: readonly Source[] = [
  ...new Set<Source>([...VALUE_SOURCES, ...CLASS_SOURCES]),
];

export type Unit = 'nTPM' | 'nCPM' | 'pTPM' | 'intensity' | 'staining level';

/** Staining levels, lowest first. */
export const STAINING_LEVELS = ['not_detected', 'low', 'medium', 'high'] as const;
export type StainingLevel = (typeof STAINING_LEVELS)[number];

/** RNA at or above this value counts as detected, in every RNA source. */
export const RNA_DETECTION_CUTOFF = 1;

export interface SourceInfo {
  /** What the source measures, for a reader. */
  readonly description: string;
  /** RNA sources only. */
  readonly detectionCutoff?: number;
  readonly title: string;
  readonly unit: Unit;
}

/** Column specifiers of a class, as the search API takes them. */
export interface ClassColumns {
  /** Class, such as Tissue enriched. */
  readonly class: string;
  readonly distribution: string;
  /** Names and values the gene is elevated in. */
  readonly elevated: string;
  readonly score: string;
}

export interface ClassFields {
  /** Word before "enriched", "enhanced" in this source's categories, such as Tissue. */
  readonly categoryPrefix: string;
  readonly columns: ClassColumns;
  /** The search field that filters by this class. */
  readonly field: string;
  /**
   * Brain cell types only: classes among neurons alone, a second field and column
   * set for the names the first one doesn't list.
   */
  readonly neurons?: { readonly columns: ClassColumns; readonly field: string };
}

export const SOURCES: Readonly<Record<Source, SourceInfo>> = {
  tissue_rna: {
    title: 'Tissue RNA',
    description: 'Bulk RNA, the higher of HPA and GTEx for each tissue',
    unit: 'nTPM',
    detectionCutoff: RNA_DETECTION_CUTOFF,
  },
  tissue_rna_hpa: {
    title: 'Tissue RNA, HPA dataset',
    description: 'Bulk RNA measured by HPA alone',
    unit: 'nTPM',
    detectionCutoff: RNA_DETECTION_CUTOFF,
  },
  tissue_rna_gtex: {
    title: 'Tissue RNA, GTEx dataset',
    description: 'Bulk RNA from GTEx alone, by tissue group',
    unit: 'nTPM',
    detectionCutoff: RNA_DETECTION_CUTOFF,
  },
  tissue_rna_fantom: {
    title: 'Tissue RNA, FANTOM5 dataset',
    description: 'CAGE tags from FANTOM5, normalized separately from the RNA-seq datasets',
    unit: 'nTPM',
    detectionCutoff: RNA_DETECTION_CUTOFF,
  },
  cell_type_rna: {
    title: 'Single-cell type RNA',
    description: 'Single-cell RNA, averaged for each cell type',
    unit: 'nCPM',
    detectionCutoff: RNA_DETECTION_CUTOFF,
  },
  brain_region_rna: {
    title: 'Brain region RNA',
    description: 'Bulk RNA in brain regions',
    unit: 'nTPM',
    detectionCutoff: RNA_DETECTION_CUTOFF,
  },
  brain_cell_type_rna: {
    title: 'Brain cell type RNA',
    description: 'Single-nucleus RNA, averaged for each brain cell type',
    unit: 'nCPM',
    detectionCutoff: RNA_DETECTION_CUTOFF,
  },
  immune_cell_rna: {
    title: 'Immune cell RNA',
    description: 'RNA in sorted blood cells and total PBMC',
    unit: 'nTPM',
    detectionCutoff: RNA_DETECTION_CUTOFF,
  },
  cell_line_rna: {
    title: 'Cell line RNA',
    description: 'RNA in cell lines',
    unit: 'nTPM',
    detectionCutoff: RNA_DETECTION_CUTOFF,
  },
  tissue_protein_ms: {
    title: 'Tissue protein, mass spectrometry',
    description: 'Protein by mass spectrometry in tissues of one female donor',
    unit: 'intensity',
  },
  cell_type_protein_ms: {
    title: 'Cell type protein, mass spectrometry',
    description: 'Protein by mass spectrometry in laser-dissected cells of one female donor',
    unit: 'intensity',
  },
  tissue_protein_ihc: {
    title: 'Tissue protein, antibody staining',
    description: 'Antibody staining of tissue sections, read by eye',
    unit: 'staining level',
  },
  cell_type_group_rna: {
    title: 'Single-cell type group RNA',
    description: 'Classes among groups of related cell types',
    unit: 'nCPM',
  },
  immune_lineage_rna: {
    title: 'Immune lineage RNA',
    description: 'Classes among immune cell lineages',
    unit: 'nTPM',
  },
  cancer_rna: {
    title: 'Cancer RNA',
    description: 'Classes among TCGA cancers',
    unit: 'pTPM',
  },
};

/**
 * Specifier prefix of a live source's value columns, such as `t_RNA_liver`. The
 * tau score sits in the same family, under `<prefix>_tau`.
 */
export const VALUE_COLUMN_PREFIX: Readonly<Record<LiveSource, string>> = {
  tissue_rna: 't_RNA_',
  cell_type_rna: 'sc_RNA_',
  brain_region_rna: 'brain_RNA_',
  brain_cell_type_rna: 'Brain_sn_RNA_',
  immune_cell_rna: 'blood_RNA_',
  cell_line_rna: 'cell_RNA_',
  tissue_protein_ms: 't_ms_',
  cell_type_protein_ms: 'ct_dvp_',
  tissue_protein_ihc: 'ct_APE_',
};

/** Specifier prefix of a tissue's overall staining level. */
export const TISSUE_STAINING_PREFIX = 't_APE_';

/** Tau columns. Cell lines and staining have none. */
export const TAU_COLUMN: Readonly<Partial<Record<LiveSource, string>>> = {
  tissue_rna: 't_RNA__tau',
  cell_type_rna: 'sc_RNA__tau',
  brain_region_rna: 'brain_RNA__tau',
  brain_cell_type_rna: 'Brain_sn_RNA__tau',
  immune_cell_rna: 'blood_RNA__tau',
  tissue_protein_ms: 't_ms__tau',
  cell_type_protein_ms: 'ct_dvp__tau',
};

/** The four column specifiers of a class share a stem: `rnats`, `rnatd`, `rnatss`, `rnatsm`. */
const classColumns = (stem: string): ClassColumns => ({
  class: `${stem}s`,
  distribution: `${stem}d`,
  score: `${stem}ss`,
  elevated: `${stem}sm`,
});

export const CLASS_FIELDS: Readonly<Record<ClassSource, ClassFields>> = {
  tissue_rna: {
    field: 'tissue_category_rna',
    categoryPrefix: 'Tissue',
    columns: classColumns('rnat'),
  },
  cell_type_rna: {
    field: 'cell_type_category_rna',
    categoryPrefix: 'Cell type',
    columns: classColumns('rnasc'),
  },
  brain_region_rna: {
    field: 'brain_category_rna',
    categoryPrefix: 'Region',
    columns: classColumns('rnabr'),
  },
  brain_cell_type_rna: {
    field: 'sc_brain_region_category_rna',
    categoryPrefix: 'Cell type',
    columns: classColumns('rnasnb'),
    neurons: {
      field: 'sc_brain_region_neuron_category_rna',
      columns: classColumns('rnasnbn'),
    },
  },
  immune_cell_rna: {
    field: 'immune_cell_category_rna',
    categoryPrefix: 'Immune cell',
    columns: classColumns('rnabc'),
  },
  cell_line_rna: {
    field: 'celline_category_rna',
    categoryPrefix: 'Cancer',
    columns: classColumns('rnacl'),
  },
  tissue_protein_ms: {
    field: 'tissue_category_ms',
    categoryPrefix: 'Tissue',
    columns: classColumns('prt'),
  },
  cell_type_protein_ms: {
    field: 'dvp_category',
    categoryPrefix: 'Cell type',
    columns: classColumns('prct'),
  },
  cell_type_group_rna: {
    field: 'cell_type_group_category_rna',
    categoryPrefix: 'Cell type',
    columns: classColumns('rnascg'),
  },
  immune_lineage_rna: {
    field: 'immune_cell_lineage_category_rna',
    categoryPrefix: 'Lineage',
    columns: classColumns('rnabl'),
  },
  cancer_rna: {
    field: 'cancer_category_rna',
    categoryPrefix: 'Cancer',
    columns: classColumns('rnaca'),
  },
};

/** The class columns of a source, or of its classes among neurons alone. */
export const classColumnsOf = (source: ClassSource, amongNeurons = false): ClassColumns => {
  const { columns, neurons } = CLASS_FIELDS[source];
  return amongNeurons && neurons ? neurons.columns : columns;
};

/** Column of the staining reliability score. */
export const STAINING_RELIABILITY_COLUMN = 'relih';
