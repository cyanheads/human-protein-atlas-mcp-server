/**
 * @fileoverview Types of what the atlas client returns: response bodies, search
 * rows, the parts of a gene record the tools use, and pictures.
 * @module services/atlas/types
 */

import type { ColumnId } from '@/services/vocabulary/types.js';

// ── Requests ────────────────────────────────────────────────────────────

/** What is asked for, which sets the timeout, the largest body, and how the body is checked. */
export type RequestKind =
  'count' | 'file' | 'genome' | 'options' | 'page' | 'picture' | 'search' | 'xml';

/** A checked body, by kind: complete, and of the type that was asked for. */
export interface AtlasBodies {
  /** The `x-total-results` header of a HEAD request. */
  count: number;
  /** A ZIP archive. */
  file: Uint8Array;
  /** Search rows for every gene. */
  genome: readonly SearchJsonRow[];
  /**
   * The `<option>` elements that HPA's search form loads after a first choice. Read
   * only when the package is built.
   */
  options: string;
  /** HTML. */
  page: string;
  /** JPEG or PNG. */
  picture: Uint8Array;
  search: readonly SearchJsonRow[];
  /** Ends with `</proteinAtlas>`. */
  xml: string;
}

/** A row of the search API, keyed by column header as sent, trailing spaces included. */
export type SearchJsonRow = Readonly<Record<string, ColumnValue>>;

export interface AtlasResponse<K extends RequestKind> {
  readonly body: AtlasBodies[K];
  /** Size of the body as read. */
  readonly bytes: number;
  readonly etag?: string;
  readonly lastModified?: string;
}

/** A value with the size the cache counts for it. */
export interface Sized<T> {
  readonly bytes: number;
  readonly value: T;
}

// ── Search rows ─────────────────────────────────────────────────────────

/** HPA's survival result for one gene, cancer, and cohort. */
export interface PrognosticValue {
  readonly is_prognostic: boolean;
  /** Text such as 2.67e-2. */
  readonly p_val: string;
  readonly prognostic: string;
  /** favorable, unfavorable, or empty. */
  readonly 'prognostic type': string;
}

/** A cell of a search row, as HPA types it. Null means HPA has no value, never zero. */
export type ColumnValue =
  | number
  | string
  | readonly string[]
  | PrognosticValue
  | Readonly<Record<string, string | null>>
  | null;

/** One gene of a search result. */
export interface SearchRow {
  readonly ensemblId: string;
  /**
   * The value under a specifier that stands for one header.
   *
   * @throws {Error} when the specifier wasn't requested or stands for several.
   */
  get(column: ColumnId): ColumnValue;
  /**
   * Whether HPA sent the column. Null reads the same for a column it no longer
   * sends as for a gene without a value.
   */
  has(column: ColumnId): boolean;
  /** The value under one header, trimmed as in `ValueColumn.header`. Null when HPA sent none. */
  read(header: string): ColumnValue;
}

// ── Gene record ─────────────────────────────────────────────────────────

/** The parts of a gene's XML the tools use. The document itself isn't kept. */
export interface GeneRecord {
  readonly antibodies: readonly AntibodyRecord[];
  readonly ensemblId: string;
  /** The record's own version, the major number only. */
  readonly majorVersion: string;
  readonly orthologs: readonly OrthologRecord[];
  /**
   * Grouped by kind, in the order of `PICTURE_KINDS`. A kind starts with the
   * pictures HPA chose for the gene, then goes antibody by antibody: the ones HPA
   * chose for it, then its samples by tissue, patient, and sample. The first
   * picture's antibody is the one to show when none was asked for.
   */
  readonly pictures: readonly PictureRef[];
  readonly staining?: {
    /** HPA writes one for each antibody. This is of the antibody of the first tissue picture. */
    readonly cancerSummary?: { readonly antibodyId: string; readonly text: string };
    readonly reliability?: string;
    readonly reliabilityBasis?: string;
    readonly summary?: string;
  };
  readonly subcellular?: {
    readonly locations: readonly { goId?: string; name: string; role: string }[];
    readonly summary?: string;
  };
  readonly symbol: string;
  readonly transcripts: readonly TranscriptRecord[];
}

export const VALIDATION_ASSAYS = [
  'staining',
  'immunofluorescence',
  'western_blot',
  'protein_array',
] as const;
export type ValidationAssay = (typeof VALIDATION_ASSAYS)[number];

/** Tumor staining of one cancer, in patients. */
export interface CancerStaining {
  /** Plain name, such as breast cancer. */
  readonly cancer: string;
  readonly high: number;
  readonly low: number;
  readonly medium: number;
  readonly notDetected: number;
}

export interface AntibodyRecord {
  readonly cellLines: readonly { locations: readonly string[]; name: string }[];
  readonly clonality?: string;
  /** Release the antibody first appeared in. */
  readonly firstRelease?: string;
  readonly id: string;
  readonly rrid?: string;
  /** In the record's order. Empty for an antibody that wasn't used on tumors. */
  readonly tumorStaining: readonly CancerStaining[];
  readonly validation: readonly { assay: ValidationAssay; basis?: string; verdict: string }[];
}

export interface TranscriptRecord {
  readonly class?: string;
  readonly dataset: 'gtex' | 'hpa';
  readonly id: string;
  readonly name: string;
}

export interface OrthologRecord {
  readonly ensemblId: string;
  readonly identityPercent?: number;
  readonly rank?: number;
  readonly species: string;
}

// ── Pictures ────────────────────────────────────────────────────────────

export const PICTURE_KINDS = ['tissue', 'cancer', 'cell', 'multiplex', 'western_blot'] as const;
export type PictureKind = (typeof PICTURE_KINDS)[number];

export const PICTURE_SIZES = ['medium', 'full'] as const;
export type PictureSize = (typeof PICTURE_SIZES)[number];

/** HPA's reading of one cell type. */
export interface CellTypeReading {
  readonly cellType: string;
  readonly intensity?: string;
  readonly level?: string;
  readonly location?: string;
  /** Multiplex only, such as >75%. */
  readonly overlap?: string;
  readonly quantity?: string;
}

/** The donor of a tissue sample, as HPA publishes it, with the reading HPA made for a tumor. */
export interface PicturePatient {
  readonly age?: string;
  readonly intensity?: string;
  readonly level?: string;
  readonly location?: string;
  readonly patientId?: string;
  readonly quantity?: string;
  readonly sex?: string;
  readonly tissueNotes?: readonly string[];
}

/** A file that shows one color of a picture alone. */
export interface ChannelFile {
  readonly color: string;
  /** Part of the cell, such as Nucleus. In multiplex, a cell type as in `CellTypeReading`, Antibody, or DAPI. */
  readonly marks: string;
  /** The full copy. */
  readonly url: string;
}

/** One picture listed in a gene record, not downloaded. */
export interface PictureRef {
  readonly antibodyId: string;
  /** HPA's sentence about the picture. For a western blot, its reading of the bands. */
  readonly caption?: string;
  /** Normal tissue and multiplex: one reading for the tissue, not for this picture. */
  readonly cellTypes?: readonly CellTypeReading[];
  /** Cell and multiplex: every color stained, of the whole picture even where `url` is a crop of it. */
  readonly channelFiles?: readonly ChannelFile[];
  /** The colors `url` shows, which can be fewer than were stained. */
  readonly channels?: readonly { color: string; marks: string }[];
  readonly kind: PictureKind;
  /** Western blots, in lane order. */
  readonly lanes?: readonly string[];
  /** Immunofluorescence: places the protein was seen in this cell line. Empty when HPA saw it in none. */
  readonly locations?: readonly string[];
  /** Tissue, cancer, or cell line. For a western blot, the antibody ID. */
  readonly name: string;
  /**
   * Multiplex: the cell types stained together, by HPA's name for the set, such as
   * Spermatogonia. One antibody can have two sets for a tissue.
   */
  readonly panel?: string;
  /** Without a reading where HPA published only the picture. */
  readonly patient?: PicturePatient;
  /** HPA's verdict on this antibody in this assay, not on this picture. */
  readonly reliability?: string;
  /** Chosen by HPA to stand for the gene or for the antibody. */
  readonly representative: boolean;
  /** Normal tissue: 1 or 2 where HPA read two samples of it, each with cell types and levels of its own. */
  readonly sample?: 1 | 2;
  /**
   * Micrometers per pixel of the full copy and of its channel files. Full copies
   * are 1,728 or 2,048 px wide and the record doesn't say which, so this gives no
   * scale for a medium copy. Absent for a crop: HPA resizes those by an amount it
   * doesn't publish.
   */
  readonly scaleUmPerPx?: number;
  /** The largest copy. */
  readonly url: string;
  readonly view: 'crop' | 'whole';
  /** Focal planes, of cilia and sperm. */
  readonly zIndex?: number;
  readonly zPlanes?: number;
}

export type PictureResult =
  | {
      readonly bytes: Uint8Array;
      readonly kind: 'served';
      readonly mimeType: 'image/jpeg' | 'image/png';
      /** The copy that was served, which can be the full one when no medium copy exists. */
      readonly size: PictureSize;
      /** Address of the served copy. */
      readonly url: string;
    }
  | {
      readonly kind: 'unavailable';
      /** `no_medium_copy` says nothing about the full copy, which wasn't asked for. */
      readonly reason: 'missing' | 'no_medium_copy' | 'not_an_image' | 'other_host';
      /** The address that has no picture, or that wasn't requested because of its host. */
      readonly url: string;
    };
