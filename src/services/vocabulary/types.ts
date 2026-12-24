/**
 * @fileoverview Types of the release snapshot (genes, names, columns, search
 * fields), of what resolving a caller's input against it gives, and of the scope
 * one tool call runs in.
 * @module services/vocabulary/types
 */

import type { Context } from '@cyanheads/mcp-ts-core';
import type { CallBudget } from '@/services/atlas/call-budget.js';
import type { ClassSource, LimitSource, LiveSource, ValueSource } from './sources.js';

// ── Release ─────────────────────────────────────────────────────────────

/** One HPA release: the version alone doesn't tell a corrected release from the first. */
export interface ReleaseId {
  /** YYYY-MM-DD. */
  readonly date: string;
  /** Such as 26.0. */
  readonly version: string;
}

/**
 * What one tool call works with. The release and its snapshot are fixed for the
 * whole call, so one answer never mixes two releases.
 */
export interface RequestScope {
  /**
   * Registers something to write to `ctx`, such as `ctx.enrich` or `ctx.content`.
   * It is written once the answer is accepted, in the order registered. A run that
   * is thrown away for a newer release writes nothing.
   */
  atEnd(write: () => void): void;
  readonly budget: CallBudget;
  /**
   * Asks HPA which release it serves, at most once per call. Call it when an answer
   * suggests a newer release than the scope's. Nothing happens when HPA can't be
   * asked, and on the second run of a call.
   *
   * @throws {ReleaseChanged} when it moved. `withRelease` catches that and runs
   *   the call again on the new release.
   */
  confirmRelease(): Promise<void>;
  readonly ctx: Context;
  /**
   * Sentences for the caller. Every layer adds, `withRelease` last, and they are
   * joined into one notice at the end.
   */
  readonly notices: string[];
  readonly release: ReleaseId;
  readonly snapshot: Snapshot;
}

// ── Snapshot ────────────────────────────────────────────────────────────

/** A column specifier of the search API, such as `rnats`. One specifier can stand for several headers. */
export type ColumnId = string;

export interface GeneEntry {
  /** HPA antibody IDs, such as HPA076165. */
  readonly antibodies: readonly string[];
  readonly description: string;
  readonly ensemblId: string;
  readonly symbol: string;
  readonly synonyms: readonly string[];
  /** Empty for a held gene without an accession. */
  readonly uniprot: readonly string[];
}

/** One value a live source holds, and where a search row carries it. */
export interface ValueColumn {
  /** Staining only. */
  readonly cellType?: string;
  readonly column: ColumnId;
  /** Cell lines only: the cancer group the line belongs to. */
  readonly group?: string;
  /** Header the search API's JSON uses, trimmed. */
  readonly header: string;
  /** The name shown, without the sample number. The tissue, for staining. */
  readonly name: string;
  /** Staining only: 1 or 2 where HPA read two samples of the tissue. */
  readonly sample?: 1 | 2;
  /** Staining only: part of the cell type, such as Microvilli. */
  readonly structure?: string;
}

/** One name a filter accepts. */
export interface NameEntry {
  readonly aliases?: readonly string[];
  /** The group HPA classes the name under, when it isn't its own. */
  readonly group?: string;
  /** Exactly as HPA spells it. */
  readonly value: string;
}

/** Accepted names of one kind, in HPA's order. Built by `createNameList`, which indexes the folded forms. */
export interface NameList {
  readonly entries: readonly NameEntry[];
  /** Exact, then folded, then alias. Undefined for a miss, or for a folded form two names share. */
  find(value: string): FoundName | undefined;
  /** What the list holds, for a sentence about a name it lacks, such as `155 single-cell types`. */
  readonly holds?: string;
  /** The `hpa_list_reference` topic that lists these names. */
  readonly topic: ReferenceTopic;
}

export interface FoundName {
  readonly entry: NameEntry;
  readonly how: 'alias' | 'exact' | 'folded';
}

/** Topics of `hpa_list_reference`. */
export const REFERENCE_TOPICS = [
  'sources',
  'tissues',
  'cell_types',
  'brain',
  'immune_cells',
  'cell_lines',
  'cancers',
  'diseases',
  'protein_classes',
  'keywords',
  'locations',
  'multiplex',
  'classification_rules',
  'reliability_labels',
  'search_fields',
  'data_status',
  'licences',
  'bulk_files',
] as const;
export type ReferenceTopic = (typeof REFERENCE_TOPICS)[number];

export const KEYWORD_TYPES = ['disease', 'biological_process', 'molecular_function'] as const;
export type KeywordType = (typeof KEYWORD_TYPES)[number];

/** One multiplex panel's tissue, with the cell types it separates. */
export interface MultiplexTissue {
  readonly cellTypes: readonly string[];
  readonly panel: string;
  readonly tissue: string;
}

/** One field of HPA's search string. */
export interface SearchField {
  readonly name: string;
  readonly slots: readonly SearchFieldSlot[];
}

/** Closed values of a slot whose accepted list depends on one or more earlier slots. */
export interface DependentSlotValues {
  /**
   * Accepted values per parent choice. Key is the parent value (or parent values
   * joined by `;` when `parents.length > 1`). An empty list means that parent has
   * no value in this slot.
   */
  readonly byParent: ReadonlyMap<string, readonly string[]>;
  /** Earlier slot indices whose chosen values pick the list. */
  readonly parents: readonly number[];
}

export interface SearchFieldSlot {
  /** Closed list that depends on earlier slots' chosen values. */
  readonly dependent?: DependentSlotValues;
  /** True when the slot's values come from the package build rather than the release's pages. */
  readonly fromBundled?: boolean;
  readonly label: string;
  /** Takes several values, joined by commas. */
  readonly multiple: boolean;
  /** The closed list of accepted values when independent of earlier slots. Absent for free text or dependent slots. */
  readonly values?: readonly string[];
}

/** Dependent slot values fetched from `/search_ajax.php` at package build time. */
export interface BundledFieldSlot {
  readonly dependent?: DependentSlotValues;
  readonly field: string;
  readonly slot: number;
  readonly values?: readonly string[];
}

export interface BundledDependentOptions {
  readonly release: ReleaseId;
  readonly slots: readonly BundledFieldSlot[];
}

/** Everything needed to check a call's inputs offline, for one release. */
export interface Snapshot {
  /** Headers behind each specifier, trimmed, in HPA's order. */
  readonly columns: ReadonlyMap<ColumnId, readonly string[]>;
  /** Release the bundled dependent search-field options were read from. */
  readonly dependentOptionsRelease: ReleaseId;
  readonly fields: ReadonlyMap<string, SearchField>;
  readonly genes: ReadonlyMap<string, GeneEntry>;
  /** Release the multiplex names were read from: they are only refreshed when the package is built. */
  readonly multiplexRelease: ReleaseId;
  readonly multiplexTissues: readonly MultiplexTissue[];
  readonly names: SnapshotNames;
  readonly origin: 'bundled' | 'cached' | 'refreshed';
  readonly release: ReleaseId;
  /** Value columns of each live source, tau excluded. */
  readonly valueColumns: Readonly<Record<LiveSource, readonly ValueColumn[]>>;
}

export interface SnapshotNames {
  /** What `elevated_in` accepts: class groups, and the tissues or cell types inside them. */
  readonly classes: Readonly<Record<ClassSource, NameList>>;
  readonly keywords: Readonly<Record<KeywordType, NameList>>;
  readonly locations: NameList;
  readonly multiplexCellTypes: NameList;
  readonly multiplexTissues: NameList;
  readonly proteinClasses: NameList;
  /** Cell types of `tissue_protein_ihc`, over all tissues. */
  readonly stainedCellTypes: NameList;
  /** What each source's values are named by. Tissues, for staining. */
  readonly values: Readonly<Record<ValueSource, NameList>>;
}

/** The raw material of a snapshot, as downloaded. */
export interface SnapshotSources {
  /** `/about/help/dataaccess`: the column list. */
  readonly dataAccessHtml: string;
  /** Dependent search-field options from a package build, or carried over from the bundled snapshot. */
  readonly dependentOptions?: BundledDependentOptions;
  /** `proteinatlas.tsv`, unzipped. */
  readonly geneTable: string;
  /** `/`: the release and the search form. */
  readonly homeHtml: string;
  /** From a package build, or carried over from the bundled snapshot. */
  readonly multiplex: {
    readonly release: ReleaseId;
    readonly tissues: readonly MultiplexTissue[];
  };
}

// ── Resolving genes ─────────────────────────────────────────────────────

export interface ResolvedGene {
  /**
   * Symbols of other genes that have this one's symbol as a synonym, when it was
   * asked for by symbol. TTF1 is a gene, and a synonym of NKX2-1.
   */
  readonly alsoSynonymOf?: readonly string[];
  readonly gene: GeneEntry;
  /** The caller's strings that led here. */
  readonly inputs: readonly string[];
}

/** An input that names several genes. */
export interface GeneCandidate {
  readonly input: string;
  readonly matchedBy: 'description' | 'symbol' | 'synonym' | 'uniprot';
  readonly matches: readonly GeneEntry[];
}

/** An input that leads to no gene. */
export interface GeneMiss {
  readonly input: string;
  /** Up to three symbols within two edits. */
  readonly nearest: readonly string[];
  /** How many genes the name fits, when they are too many to list as candidates. */
  readonly sharedBy?: number;
}

export interface GeneResolution {
  readonly candidates: readonly GeneCandidate[];
  /** One entry per gene, in the order first named. */
  readonly genes: readonly ResolvedGene[];
  readonly notFound: readonly GeneMiss[];
}

// ── Resolving names ─────────────────────────────────────────────────────

export interface NameHit extends FoundName {
  readonly kind: 'hit';
}

/** A name no list entry matches. The tool, or `focus`, decides whether that is an error. */
export interface NameMiss {
  /** What the searched list holds, from `NameList.holds`. */
  readonly holds?: string;
  readonly kind: 'miss';
  /** Up to five accepted values: shared words first, then the smallest edit distance. */
  readonly nearest: readonly string[];
  /** Why the name has no match, where HPA's names split or pool what was asked for. */
  readonly note?: string;
  readonly topic: ReferenceTopic;
  readonly value: string;
}

export type NameMatch = NameHit | NameMiss;

/** One cancer the caller named, by each dataset's own labels. An empty list means the dataset doesn't cover it. */
export interface CancerLabels {
  readonly cptac: readonly CptacLabel[];
  readonly kind: 'hit';
  /** As named by the caller: a plain name, or one dataset's label. */
  readonly name: string;
  /** Plain name in the staining data, such as pancreatic cancer. */
  readonly staining?: string;
  readonly tcga: readonly TcgaLabel[];
}

export interface CptacLabel {
  /** Abbreviation in `cancer_cptac`, such as Pancreatic DAC. Never shown. */
  readonly file: string;
  /** Full label, which is also the search value. */
  readonly label: string;
}

export interface TcgaLabel {
  readonly label: string;
  /** An independent cohort exists beside TCGA. */
  readonly validated: boolean;
}

// ── Search clauses ──────────────────────────────────────────────────────

export const CLASS_LEVELS = ['any', 'enriched', 'group_enriched', 'enhanced', 'highest'] as const;
export type ClassLevel = (typeof CLASS_LEVELS)[number];

export const SECRETED_TO = [
  'blood',
  'brain',
  'digestive_system',
  'extracellular_matrix',
  'female_reproductive_system',
  'male_reproductive_system',
  'other_tissues',
  'unknown_location',
  'intracellular_and_membrane',
  'immunoglobulin_genes',
] as const;
export type SecretedTo = (typeof SECRETED_TO)[number];

/** The filters of `hpa_search_genes` that HPA applies itself, as the caller wrote the names. */
export interface SearchFilters {
  readonly advancedQuery?: string | undefined;
  readonly elevatedIn?:
    | readonly { level: ClassLevel; name: string; source: ClassSource }[]
    | undefined;
  /** Ensembl IDs, at most 400. */
  readonly geneIds?: readonly string[] | undefined;
  readonly keyword?: { type: KeywordType; value: string } | undefined;
  readonly location?: { mainOnly: boolean; name: string } | undefined;
  readonly prognostic?:
    | { cancer: string; direction: SurvivalDirection; validatedOnly: boolean }
    | undefined;
  readonly proteinClasses?: readonly string[] | undefined;
  readonly secretedTo?: SecretedTo | undefined;
  readonly stainedCellType?: { cellType: string; tissue: string } | undefined;
  readonly tumorProtein?: { cancer: string; direction: ChangeDirection } | undefined;
}

/** The input a clause came from. `advanced_query` decides how HPA's refusal is reported. */
export type ClauseFilter =
  | 'advanced_query'
  | 'elevated_in'
  | 'genes'
  | 'keyword'
  | 'location'
  | 'prognostic'
  | 'protein_class'
  | 'secreted_to'
  | 'stained_cell_type'
  | 'tumor_protein';

/** One part of the search string, joined to the others by AND. */
export interface Clause {
  /** The filter as it ran, after names were mapped, for `applied_filters` and `filter_counts`. */
  readonly applied: string;
  readonly filter: ClauseFilter;
  /** A sentence for the caller, such as the class group a tissue was read as. */
  readonly notice?: string;
  /** Where the filter looks, when it names a place a value can be shown for. */
  readonly place?: Place;
  /** `prognostic` only. */
  readonly survival?: SurvivalSought;
  /** As HPA takes it, not percent-encoded. */
  readonly text: string;
  /** `tumor_protein` only. */
  readonly tumorProtein?: TumorChangeSought;
  /** True when the clause matched a bundled dependent option whose list can lag HPA's release. */
  readonly usesBundledOptions?: true;
}

export type SurvivalDirection = 'any' | 'favorable' | 'unfavorable';

/** The survival results a filter matches. */
export interface SurvivalSought {
  readonly cancers: readonly TcgaLabel[];
  readonly direction: SurvivalDirection;
  readonly validatedOnly: boolean;
}

/** Of protein in tumor against normal tissue. */
export type ChangeDirection = 'any' | 'down' | 'up';

/** The changes between tumor and normal tissue a filter matches. */
export interface TumorChangeSought {
  readonly cancers: readonly CptacLabel[];
  readonly direction: ChangeDirection;
}

/** One name in one source, with the columns its value is read from: several for a group of tissues. */
export interface Place {
  readonly columns: readonly ValueColumn[];
  readonly name: string;
  readonly source: ClassSource | LimitSource;
}

export interface ParsedQuery {
  readonly clauses: readonly Clause[];
  /** Values of fields without a closed list, which nothing here could check. */
  readonly unchecked: readonly { field: string; value: string }[];
}
