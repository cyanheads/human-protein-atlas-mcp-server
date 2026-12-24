/**
 * @fileoverview Types of the local index: the seven data files, what each one
 * answers, and the state of its load.
 * @module services/index/types
 */

export const INDEX_FILES = [
  'rna_tissue_hpa',
  'rna_tissue_gtex',
  'rna_tissue_fantom',
  'cancer_data',
  'cancer_cptac',
  'interaction_consensus',
  'blood_pea_disease_de',
] as const;
export type IndexFile = (typeof INDEX_FILES)[number];

/** Reads one loaded file. Every method is synchronous. */
export interface IndexReaders {
  blood_pea_disease_de: DiseaseReader;
  cancer_cptac: { changes(ensemblId: string): readonly CptacChange[] };
  cancer_data: { staining(ensemblId: string): readonly CancerStaining[] };
  interaction_consensus: { partners(ensemblId: string): readonly InteractionPartner[] };
  rna_tissue_fantom: TissueValueReader;
  rna_tissue_gtex: TissueValueReader;
  rna_tissue_hpa: TissueValueReader;
}
export type IndexReader<K extends IndexFile> = IndexReaders[K];

export interface TissueValueReader {
  /** Every tissue in the file, sorted. */
  readonly tissues: readonly string[];
  /** Normalized values by tissue, measured ones only. Undefined when the file lacks the gene. */
  values(ensemblId: string): ReadonlyMap<string, number> | undefined;
}

/** Tumor staining of one cancer, in patients. */
export interface CancerStaining {
  /** Plain name, such as breast cancer. */
  readonly cancer: string;
  readonly high: number;
  readonly low: number;
  readonly medium: number;
  readonly notDetected: number;
}

/** Protein in tumor against normal tissue. */
export interface CptacChange {
  readonly adjustedP: number;
  /** As published: some values are smaller than a number can hold. */
  readonly adjustedPText: string;
  /** The file's abbreviated label, for `CptacLabel.file`. */
  readonly cancerFileLabel: string;
  readonly log2FoldChange: number;
}

export interface InteractionPartner {
  /** Such as intact, biogrid, bioplex, opencell, rosettafold2ppi. */
  readonly datasets: readonly string[];
  readonly ensemblId: string;
}

// ── Plasma disease profiles ─────────────────────────────────────────────

export const DISEASE_CONTROLS = ['healthy', 'class', 'all_other'] as const;
export type DiseaseControl = (typeof DISEASE_CONTROLS)[number];

export const PLASMA_PLATFORMS = ['olink', 'somascan'] as const;
export type PlasmaPlatform = (typeof PLASMA_PLATFORMS)[number];

/** As their makers write them, for sentences. */
export const PLATFORM_NAMES: Readonly<Record<PlasmaPlatform, string>> = {
  olink: 'Olink',
  somascan: 'SomaScan',
};

export interface DiseaseEntry {
  /** Such as Cancer or Autoimmune. */
  readonly class: string;
  /** Comparisons the file holds, by platform. */
  readonly comparisons: readonly { control: DiseaseControl; platform: PlasmaPlatform }[];
  readonly name: string;
}

/** Which rows a request is about, before direction and p are applied. */
export interface DiseaseSubject {
  /** Exactly as in `DiseaseEntry.name`. */
  readonly disease?: string | undefined;
  readonly ensemblIds?: readonly string[] | undefined;
  readonly platform?: PlasmaPlatform | undefined;
}

export interface DiseaseQuery extends DiseaseSubject {
  readonly control: DiseaseControl;
  readonly direction: 'any' | 'down' | 'up';
  readonly limit: number;
  readonly maxAdjustedP: number;
  readonly offset: number;
}

export interface DiseaseRow {
  readonly adjustedP: number;
  readonly adjustedPText: string;
  /** Such as OID20925 or seq.16561.9. */
  readonly assayId: string;
  readonly control: DiseaseControl;
  readonly disease: string;
  readonly diseaseClass: string;
  readonly ensemblId: string;
  readonly log2FoldChange: number;
  /** Mean importance in HPA's model, 0 to 100. */
  readonly modelImportance?: number;
  /** Of 100 training runs, how many chose the protein. */
  readonly modelSelectedIn?: number;
  readonly platform: PlasmaPlatform;
}

export interface DiseasePage {
  /** Matching rows by platform, Olink first, over all pages. */
  readonly groups: readonly { platform: PlasmaPlatform; total: number }[];
  /** Olink first, then by absolute fold change, ties by p, then assay. */
  readonly rows: readonly DiseaseRow[];
  readonly total: number;
}

/** What the file measured for a subject, whatever the direction and p, for the default control and zero hits. */
export interface DiseaseCoverage {
  /** The row closest to significance under the control asked about. */
  readonly closest?: DiseaseRow;
  /** Rows by comparison. A comparison without rows is left out. */
  readonly comparisons: readonly {
    control: DiseaseControl;
    platform: PlasmaPlatform;
    rows: number;
  }[];
  /** Diseases measured under the control asked about. */
  readonly diseases: number;
  /** Requested genes without a row under the control asked about. */
  readonly genesWithoutRows: readonly string[];
}

export interface DiseaseReader {
  coverage(subject: DiseaseSubject, control: DiseaseControl): DiseaseCoverage;
  readonly diseases: readonly DiseaseEntry[];
  /** Whether the file holds any row for the subject under the control. Settles an omitted `control`. */
  hasControl(subject: DiseaseSubject, control: DiseaseControl): boolean;
  search(query: DiseaseQuery): DiseasePage;
}

// ── Load state ──────────────────────────────────────────────────────────

export interface FileStatus {
  readonly bytesDone?: number;
  readonly bytesTotal?: number;
  readonly file: IndexFile;
  /** Last-Modified date HPA sent, YYYY-MM-DD. */
  readonly fileDate?: string;
  /** Without a path or an address. */
  readonly lastError?: string;
  /** Epoch milliseconds before which a failed file isn't tried again. */
  readonly retryAt?: number;
  readonly rows?: number;
  readonly state: 'failed' | 'loading' | 'not_loaded' | 'ready';
  /** Tools that read the file. */
  readonly usedBy: readonly string[];
}

export interface IndexStatus {
  readonly files: readonly FileStatus[];
  /** `memory` when the index folder can't be written. */
  readonly storage: 'disk' | 'memory';
}
