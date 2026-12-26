/**
 * @fileoverview Types of the local index: the nine data files, what each one
 * answers, and the state of its load.
 * @module services/index/types
 */

import type { CancerStaining } from '@/services/atlas/types.js';

export const INDEX_FILES = [
  'rna_tissue_hpa',
  'rna_tissue_gtex',
  'rna_tissue_fantom',
  'cancer_data',
  'cancer_cptac',
  'interaction_consensus',
  'blood_pea_disease_de',
  'rna_cell_lines',
  'rna_cell_line_tcga_comparison',
] as const;
export type IndexFile = (typeof INDEX_FILES)[number];

/** Reads one loaded file. Every method is synchronous. */
export interface IndexReaders {
  blood_pea_disease_de: DiseaseReader;
  cancer_cptac: { changes(ensemblId: string): readonly CptacChange[] };
  /** Counts of one of the gene's antibodies. The file doesn't say which. */
  cancer_data: { staining(ensemblId: string): readonly CancerStaining[] };
  interaction_consensus: { partners(ensemblId: string): readonly InteractionPartner[] };
  rna_cell_line_tcga_comparison: CellLineTcgaReader;
  rna_cell_lines: CellLineReader;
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

export const DISEASE_SORTS = ['fold_change', 'adjusted_p', 'importance'] as const;
export type DiseaseSort = (typeof DISEASE_SORTS)[number];

export const PLASMA_PLATFORMS = ['olink', 'somascan'] as const;
export type PlasmaPlatform = (typeof PLASMA_PLATFORMS)[number];

/** Olink assay panels, derived from the assay ID prefix (`OID2…` and `OID4…`). */
export const OLINK_PANELS = ['Explore 1536', 'Explore HT'] as const;
export type OlinkPanel = (typeof OLINK_PANELS)[number];

/** Plasma technologies compared across platforms by `min_platforms`, in display order. */
export const PLASMA_TECHNOLOGIES = ['Olink Explore 1536', 'Olink Explore HT', 'SomaScan'] as const;
export type PlasmaTechnology = (typeof PLASMA_TECHNOLOGIES)[number];

export type MinPlatforms = 2 | 3;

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
  readonly maxAdjustedP?: number | undefined;
  readonly offset: number;
  readonly sort?: DiseaseSort | undefined;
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
  /** Total training runs of HPA's model for this assay (100 for Explore 1536, 10 for Explore HT and SomaScan). */
  readonly modelRuns?: number;
  /** How many of HPA's model runs chose the protein. */
  readonly modelSelectedIn?: number;
  /** Profiled disease technologies that did not measure this protein. Present only in `min_platforms` mode when non-empty. */
  readonly notMeasuredOn?: readonly PlasmaTechnology[];
  /** Olink panel derived from the assay ID (`OID2…` Explore 1536, `OID4…` Explore HT). */
  readonly panel?: OlinkPanel;
  readonly platform: PlasmaPlatform;
  /** Technologies where this protein passed HPA's cross-technology cutoffs in the same direction. Present only in `min_platforms` mode. */
  readonly platformsAgreeing?: MinPlatforms;
}

export interface MultiPlatformQuery {
  readonly direction: 'any' | 'down' | 'up';
  /** Exactly as in `DiseaseEntry.name`. */
  readonly disease: string;
  readonly ensemblIds?: readonly string[] | undefined;
  readonly limit: number;
  readonly minPlatforms: MinPlatforms;
  readonly offset: number;
}

export interface MultiPlatformPage extends DiseasePage {
  /** Technologies profiled for `disease` under `all_other`, in canonical order. */
  readonly profiledTechnologies: readonly PlasmaTechnology[];
  /** Distinct proteins returned on this page (for protein-level `next_offset`). */
  readonly proteinsReturned: number;
}

export interface DiseaseGroup {
  readonly panel?: OlinkPanel;
  readonly platform: PlasmaPlatform;
  readonly total: number;
}

export interface DiseasePage {
  /** Matching rows by platform and panel (Explore 1536, Explore HT, other Olink, SomaScan), over all pages. */
  readonly groups: readonly DiseaseGroup[];
  /** By platform and panel, then by the requested sort order, ties by assay. */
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
}

export interface DiseaseReader {
  coverage(subject: DiseaseSubject, control: DiseaseControl): DiseaseCoverage;
  readonly diseases: readonly DiseaseEntry[];
  /** Whether the file holds any row for the subject under the control. Settles an omitted `control`. */
  hasControl(subject: DiseaseSubject, control: DiseaseControl): boolean;
  search(query: DiseaseQuery): DiseasePage;
  /** HPA's cross-technology agreement query on `all_other` rows for one disease. */
  searchByPlatforms(query: MultiPlatformQuery): MultiPlatformPage;
}

// ── Cell lines and TCGA tumor comparisons ───────────────────────────────

/** One cell line from `rna_cell_lines.tsv.zip`. Blank HPA cells stay omitted. */
export interface CellLineEntry {
  readonly cancerCellLine: boolean;
  readonly cellLine: string;
  readonly cellosaurusId?: string;
  readonly diseaseSubtype?: string;
  readonly patient?: string;
  /** Primary disease normalized to snapshot group spelling (e.g. `Head and neck cancer`). */
  readonly primaryDisease: string;
  readonly primaryOrMetastasis?: string;
  readonly sampleCollectionSite?: string;
}

export interface CellLineReader {
  /** Cell lines in one cancer group (matched folded), in file order. */
  byDisease(primaryDisease: string): readonly CellLineEntry[];
  /** Distinct primary diseases in the file, sorted. */
  readonly diseases: readonly string[];
}

/** One row from `rna_cell_line_tcga_comparison.tsv.zip`. */
export interface CellLineTcgaComparison {
  readonly cellLine: string;
  readonly correlation: number;
  readonly enrichmentScore: number;
  readonly rank: number;
  readonly tcgaCode: string;
}

export interface CellLineTcgaReader {
  /** TCGA comparisons for the given cell lines, keyed by cell line name. */
  forLines(cellLines: readonly string[]): ReadonlyMap<string, readonly CellLineTcgaComparison[]>;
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
