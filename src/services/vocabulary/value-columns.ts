/**
 * @fileoverview Which column of a search row holds the value of which tissue, cell
 * type, or cell line. HPA states it only in the wording of its column headers.
 * @module services/vocabulary/value-columns
 */

import { fold } from './fold.js';
import {
  LIVE_SOURCES,
  type LiveSource,
  TISSUE_STAINING_PREFIX,
  VALUE_COLUMN_PREFIX,
} from './sources.js';
import type { ColumnId, ValueColumn } from './types.js';

type Columns = ReadonlyMap<ColumnId, readonly string[]>;

/** Follows the prefix in a tau column: `t_RNA__tau`. */
const TAU = '_tau';

/** `skin 2` as skin, sample 2. */
const NUMBERED_SAMPLE = /^(.+) ([12])$/;

/**
 * Reads the value columns of every live source.
 *
 * @param lineGroups The cell line groups as the search form spells them. A column
 *   ID holds the same name in lower case with underscores.
 * @throws {Error} when a source has no column left, or a header is worded differently.
 */
export function readValueColumns(
  columns: Columns,
  lineGroups: readonly string[],
): Record<LiveSource, ValueColumn[]> {
  const groups = new Map(lineGroups.map((group) => [fold(group), group]));
  return Object.fromEntries(
    LIVE_SOURCES.map((source) => {
      const found = columnsUnder(columns, VALUE_COLUMN_PREFIX[source], (column, header) =>
        readHeader(source, column, header, groups),
      );
      if (found.length === 0) throw new Error(`HPA's column list has no values for ${source}.`);
      return [source, found];
    }),
  ) as Record<LiveSource, ValueColumn[]>;
}

/** The overall staining level of each tissue: its strongest cell type, over both samples. */
export const readTissueLevels = (columns: Columns): ValueColumn[] =>
  columnsUnder(columns, TISSUE_STAINING_PREFIX, (column, header) => ({
    column,
    header,
    name: nameIn(header),
  }));

/**
 * The numbered names in a source's headers, by the folded name they are shown
 * under: `skin 1` and `skin 2` for `skin`.
 */
export function numberedNames(columns: readonly ValueColumn[]): Map<string, string[]> {
  const numbered = new Map<string, string[]>();
  for (const { header, name } of columns) {
    const [inHeader = ''] = nameIn(header).split(' - ');
    // Alveolar cells type 1 is shown with its number, which counts no samples.
    if (NUMBERED_SAMPLE.exec(inHeader)?.[1] !== name) continue;
    const names = numbered.get(fold(name)) ?? [];
    if (!names.includes(inHeader)) names.push(inHeader);
    numbered.set(fold(name), names);
  }
  return numbered;
}

const columnsUnder = (
  columns: Columns,
  prefix: string,
  read: (column: ColumnId, header: string) => ValueColumn,
): ValueColumn[] =>
  Array.from(columns).flatMap(([column, headers]) =>
    column.startsWith(prefix) && column !== `${prefix}${TAU}`
      ? headers.map((header) => read(column, header))
      : [],
  );

function readHeader(
  source: LiveSource,
  column: ColumnId,
  header: string,
  lineGroups: ReadonlyMap<string, string>,
): ValueColumn {
  const name = nameIn(header);
  switch (source) {
    case 'tissue_protein_ihc':
      return { column, header, ...readStainingName(name) };
    case 'tissue_rna':
      return { column, header, name: name.replace(NUMBERED_SAMPLE, '$1') };
    case 'tissue_protein_ms':
      // One of its twenty names, Stomach, is capitalized.
      return { column, header, name: name.toLowerCase() };
    case 'cell_line_rna': {
      const group = lineGroups.get(fold(column.slice(VALUE_COLUMN_PREFIX.cell_line_rna.length)));
      if (group === undefined) throw new Error(`HPA lists no cell line group for ${column}.`);
      return { column, header, name, group };
    }
    default:
      return { column, header, name };
  }
}

/** The name in `Cell line RNA - BJ [Human fibroblast] [nTPM]`: after the assay, before the unit. */
function nameIn(header: string): string {
  const assayEnd = header.indexOf(' - ');
  if (assayEnd === -1) throw new Error(`HPA's column "${header}" names no tissue or cell type.`);
  return header.slice(assayEnd + 3).replace(/ \[[^[\]]*\]$/, '');
}

/** The parts of `skin 1 - cells in basal layer` and `colon - enterocytes - Microvilli`. */
function readStainingName(
  name: string,
): Pick<ValueColumn, 'cellType' | 'name' | 'sample' | 'structure'> {
  const [tissue = '', cellType, ...structure] = name.split(' - ');
  if (!cellType) throw new Error(`HPA's staining column "${name}" names no cell type.`);
  const [, plain, sample] = NUMBERED_SAMPLE.exec(tissue) ?? [];
  return {
    name: plain ?? tissue,
    cellType,
    ...(sample && { sample: sample === '1' ? 1 : 2 }),
    ...(structure.length > 0 && { structure: structure.join(' - ') }),
  };
}
