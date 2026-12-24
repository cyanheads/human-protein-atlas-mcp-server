/**
 * @fileoverview Search rows for tools that run on the snapshot of the package, which
 * ask for more columns than `SEARCH_ROWS` has. The added cells are as HPA sent them,
 * release 26.0.
 *
 * Human Protein Atlas (v26.proteinatlas.org), CC BY 4.0.
 *
 * @module tests/helpers/atlas-rows
 */

import { readFileSync } from 'node:fs';
import type { SearchJsonRow } from '@/services/atlas/types.js';
import { BUNDLED_SNAPSHOT } from './bundled-snapshot.js';
import type { SearchTable } from './fake-atlas.js';
import { SEARCH_ROWS } from './fixtures.js';

type Cells = Record<string, SearchJsonRow[string]>;

const MORE = JSON.parse(
  readFileSync(new URL('../fixtures/more-cells.json', import.meta.url), 'utf8'),
) as {
  readonly cellTypesNotMeasuredInOR4F5: readonly string[];
  readonly cellTypesOfCYP3A4: Readonly<Record<string, string>>;
  readonly profiles: Readonly<Record<string, Cells>>;
  readonly stainingOfCYP3A4: Readonly<Record<string, string>>;
};

/** Trimmed headers of every column whose specifier starts with this. */
const headersOf = (prefix: string): string[] =>
  Array.from(BUNDLED_SNAPSHOT.columns).flatMap(([id, headers]) =>
    id.startsWith(prefix) && !id.endsWith('_tau') ? headers : [],
  );

const cellTypeHeader = (name: string) => `Single Cell Type RNA - ${name} [nCPM]`;
const stainingHeader = (name: string) => `Tissue Cell type Annotation (IH) - ${name}`;

const rename = (cells: Readonly<Record<string, string>>, header: (name: string) => string): Cells =>
  Object.fromEntries(Object.entries(cells).map(([name, value]) => [header(name), value]));

const fill = (headers: readonly string[], value: string | null): Cells =>
  Object.fromEntries(headers.map((header) => [header, value]));

/** Not filled in where they weren't captured. The snapshot has some of them, and no tool reads the rest. */
const NOT_ASKED_FOR: ReadonlySet<string> = new Set([
  'Antibody',
  'Antibody RRID',
  'Gene description',
  'Gene synonym',
  'Position',
  'RNA tissue cell type enrichment',
  'Spatial region specificity',
  'Subcellular location',
  'Uniprot',
]);

/** What HPA answers about a gene as a whole: classes, scores, places, clusters. */
const PROFILE_HEADERS: readonly string[] = [
  ...new Set([
    ...Object.keys(SEARCH_ROWS[0] ?? {}).filter((header) => !/ (?:RNA|MS|protein) - /.test(header)),
    ...Object.keys(MORE.profiles.SLC30A8 ?? {}),
    'Blood expression cluster',
    'RNA blood cell specificity score',
    'RNA blood lineage specific nTPM',
    'RNA blood lineage specificity score',
    'RNA brain regional specificity score',
    'RNA cell line specificity score',
    'RNA single nuclei brain neurons specific nCPM',
    'RNA single nuclei brain neurons specificity score',
    'RNA single nuclei brain specificity score',
  ]),
].filter((header) => !/Annotation \(IH\)|prognostics/.test(header) && !NOT_ASKED_FOR.has(header));

/** Values of single genes, over all names of the source. */
const VALUES: Readonly<Record<string, Cells>> = {
  CYP3A4: {
    ...rename(MORE.cellTypesOfCYP3A4, cellTypeHeader),
    ...fill(headersOf('ct_APE_'), null),
    ...rename(MORE.stainingOfCYP3A4, stainingHeader),
  },
  OR4F5: {
    ...fill(headersOf('t_RNA_'), '0.0'),
    ...fill(headersOf('sc_RNA_'), '0.0'),
    ...fill(MORE.cellTypesNotMeasuredInOR4F5.map(cellTypeHeader), null),
  },
};

const capturedRow = (symbol: string): SearchJsonRow =>
  SEARCH_ROWS.find(({ Gene }) => Gene === symbol) ?? {};

/** Later cells lose to the captured ones: a header there can end in a space. */
function rowOf(symbol: string): SearchJsonRow {
  const captured = capturedRow(symbol);
  const known = new Set(Object.keys(captured).map((header) => header.trim()));
  const later = {
    ...fill(PROFILE_HEADERS, null),
    ...VALUES[symbol],
    ...MORE.profiles[symbol],
  };
  return {
    ...captured,
    ...Object.fromEntries(Object.entries(later).filter(([header]) => !known.has(header))),
  };
}

/**
 * Rows of ALB, CEACAM5, CYP3A4, EGFR, OR4F5, and SLC30A8, with every column of
 * `hpa_get_gene`, and with every value of these sources:
 *
 * | Gene | Sources |
 * |:--|:--|
 * | ALB, CEACAM5, SLC30A8 | `tissue_rna`, `brain_region_rna`, `immune_cell_rna`, both by mass spectrometry |
 * | CYP3A4 | the same, `cell_type_rna`, `tissue_protein_ihc` |
 * | OR4F5 | `tissue_rna`, `cell_type_rna` |
 * | EGFR | none |
 *
 * Asking for any other value fails. The tau scores of EGFR and OR4F5 were captured for
 * `tissue_rna` and `cell_type_rna` alone, and the others stand as null.
 */
export const ATLAS_ROWS: readonly SearchJsonRow[] = [
  'ALB',
  'CEACAM5',
  'CYP3A4',
  'EGFR',
  'OR4F5',
  'SLC30A8',
].map(rowOf);

/** Answers searches of the package's own snapshot. */
export const ATLAS_TABLE: SearchTable = { rows: ATLAS_ROWS, columns: BUNDLED_SNAPSHOT.columns };

/** The row of one gene, with some cells changed. */
export const atlasRow = (symbol: string, changes: Cells = {}): SearchJsonRow => {
  const row = ATLAS_ROWS.find(({ Gene }) => Gene === symbol);
  if (!row) throw new Error(`No row of ${symbol}.`);
  return { ...row, ...changes };
};

/** The row of one gene under the names of others, for lists longer than the captured genes. */
export const copiesOf = (symbol: string, ensemblIds: readonly string[]): SearchJsonRow[] =>
  ensemblIds.map((id) =>
    atlasRow(symbol, { Ensembl: id, Gene: BUNDLED_SNAPSHOT.genes.get(id)?.symbol ?? id }),
  );
