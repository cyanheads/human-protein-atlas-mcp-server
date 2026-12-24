/**
 * @fileoverview From a name in a source to the columns that hold its value, and to
 * the other sources that have the name.
 * @module services/vocabulary/places
 */

import { CLASS_GROUPS } from './class-groups.js';
import {
  CLASS_SOURCES,
  type ClassSource,
  LIMIT_SOURCES,
  type LimitSource,
  type Source,
} from './sources.js';
import type { NameList, Place, Snapshot, ValueColumn } from './types.js';
import { readTissueLevels } from './value-columns.js';

/** Value columns of a source. Staining has one level per tissue here, and three class sources have none. */
function columnsOf(snapshot: Snapshot, source: ClassSource | LimitSource): readonly ValueColumn[] {
  if (source === 'tissue_protein_ihc') return readTissueLevels(snapshot.columns);
  const columns: Readonly<Partial<Record<Source, readonly ValueColumn[]>>> = snapshot.valueColumns;
  return columns[source] ?? [];
}

/**
 * The columns a name's value is read from: its own, or those of every member when
 * it names a group. Undefined where HPA publishes no value for the name.
 */
export function findPlace(
  snapshot: Snapshot,
  source: ClassSource | LimitSource,
  name: string,
): Place | undefined {
  const all = columnsOf(snapshot, source);
  const values: Readonly<Partial<Record<Source, NameList>>> = snapshot.names.values;
  // Class lists capitalize names that value columns don't: Liver, liver.
  const own = values[source]?.find(name);
  if (own && own.how !== 'alias') {
    const { value } = own.entry;
    return { source, name: value, columns: all.filter((column) => column.name === value) };
  }
  const members = groupMembers(snapshot, source, name);
  const columns = all.filter((column) => members.includes(column.name));
  return columns.length > 0 ? { source, name, columns } : undefined;
}

/** The names inside a class group. Empty for a name that is no group. */
export function groupMembers(
  snapshot: Snapshot,
  source: ClassSource | LimitSource,
  group: string,
): readonly string[] {
  if (source === 'cell_line_rna') {
    return snapshot.valueColumns.cell_line_rna.flatMap((line) =>
      line.group === group ? line.name : [],
    );
  }
  return CLASS_GROUPS[source]?.find((entry) => entry.group === group)?.members ?? [];
}

const everyOne = new Intl.ListFormat('en', { type: 'conjunction' });

/**
 * Where else a name is accepted, as a sentence for the error about it.
 *
 * @param kind `classes` for a name of `elevated_in`, `values` for one of a value limit.
 */
export function describeElsewhere(
  snapshot: Snapshot,
  name: string,
  kind: 'classes' | 'values',
): string | undefined {
  const lists: readonly (readonly [Source, NameList])[] =
    kind === 'classes'
      ? CLASS_SOURCES.map((source) => [source, snapshot.names.classes[source]])
      : LIMIT_SOURCES.map((source) => [source, snapshot.names.values[source]]);
  const sentences: string[] = [];

  const holders = lists.flatMap(([source, names]) => {
    const found = names.find(name);
    return found ? `${source} has "${found.entry.value}"` : [];
  });
  if (holders.length > 0) sentences.push(`${everyOne.format(holders)}.`);

  const filter = multiplexFilter(snapshot, name);
  if (filter) sentences.push(`For ${name.trim()} alone, pass ${filter}.`);
  return sentences.length > 0 ? sentences.join(' ') : undefined;
}

/** The input of `hpa_search_genes` that finds a cell type by multiplex staining, when it separates that type. */
export function multiplexFilter(snapshot: Snapshot, name: string): string | undefined {
  const cellType = snapshot.names.multiplexCellTypes.find(name)?.entry.value;
  const stained = snapshot.multiplexTissues.find(
    ({ cellTypes }) => cellType !== undefined && cellTypes.includes(cellType),
  );
  return stained && `stained_cell_type { tissue: "${stained.tissue}", cell_type: "${cellType}" }`;
}
