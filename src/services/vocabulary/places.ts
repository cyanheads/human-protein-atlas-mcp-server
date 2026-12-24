/**
 * @fileoverview From a name in a source to the columns that hold its value, and to
 * the other sources that have the name.
 * @module services/vocabulary/places
 */

import { everyOne } from '@/utils/word-lists.js';
import { CLASS_GROUPS, type ClassGroup } from './class-groups.js';
import { withAliases } from './name-aliases.js';
import { createNameList } from './name-resolver.js';
import {
  CLASS_SOURCES,
  type ClassSource,
  LIMIT_SOURCES,
  type LimitSource,
  type Source,
} from './sources.js';
import type {
  FoundName,
  NameList,
  NameMiss,
  Place,
  ReferenceTopic,
  Snapshot,
  ValueColumn,
} from './types.js';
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

/**
 * The class group a name means in a source whose values its members have, such as
 * Brain in `tissue_rna`. Groups of cell lines aren't among them.
 */
export function findGroup(
  source: Source,
  name: string,
): (ClassGroup & Pick<FoundName, 'how'>) | undefined {
  const groups = CLASS_GROUPS[source] ?? [];
  const found = createNameList('tissues', withAliases(groups.map(({ group }) => group))).find(name);
  const group = groups.find((entry) => entry.group === found?.entry.value);
  return found && group && { ...group, how: found.how };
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
  const classed = kind === 'values' && holders.length === 0 && findClassed(snapshot, name);
  if (classed) {
    sentences.push(`elevated_in takes "${classed.value}" with source ${classed.source}.`);
  }

  const filter = multiplexFilter(snapshot, name);
  if (filter) sentences.push(`For ${name.trim()} alone, pass ${filter}.`);
  return sentences.length > 0 ? sentences.join(' ') : undefined;
}

interface ClassedName {
  readonly source: ClassSource;
  readonly topic: ReferenceTopic;
  /** As HPA spells it. */
  readonly value: string;
}

/** The first source that sets classes for a name. */
function findClassed({ names }: Snapshot, name: string): ClassedName | undefined {
  for (const source of CLASS_SOURCES) {
    const list = names.classes[source];
    const found = list.find(name);
    if (found) return { source, topic: list.topic, value: found.entry.value };
  }
  return;
}

/** More members than this are counted instead of named: a cell line group has up to 232. */
export const MAX_NAMED_MEMBERS = 10;

/**
 * The miss for a name without a value of its own that HPA sets classes for, such as
 * an immune cell lineage or a group of cell lines. Undefined when it sets none.
 */
export function missClassed(snapshot: Snapshot, name: string): NameMiss | undefined {
  const classed = findClassed(snapshot, name);
  if (!classed) return;
  const { source, topic, value } = classed;
  const members = groupMembers(snapshot, source, value);
  const named = members.length <= MAX_NAMED_MEMBERS ? members : [];
  const next =
    members.length === 0
      ? "hpa_get_gene shows a gene's class there, and elevated_in of hpa_search_genes finds the genes elevated in it."
      : named.length > 0
        ? `To read values, pass its members: ${everyOne.format(named)}.`
        : source === 'cell_line_rna'
          ? `Use hpa_find_cell_lines with cancer "${value}" to read all ${members.length} lines, or pass some of them here: hpa_list_reference with topic ${topic} and filter ${value} lists them.`
          : `To read values, pass some of its ${members.length} members: hpa_list_reference with topic ${topic} and filter ${value} lists them.`;
  return {
    kind: 'miss',
    value: name,
    topic,
    nearest: named,
    note: `HPA gives it classes in ${source}, without values. ${next}`,
  };
}

/** The input of `hpa_search_genes` that finds a cell type by multiplex staining, when it separates that type. */
export function multiplexFilter(snapshot: Snapshot, name: string): string | undefined {
  const cellType = snapshot.names.multiplexCellTypes.find(name)?.entry.value;
  const stained = snapshot.multiplexTissues.find(
    ({ cellTypes }) => cellType !== undefined && cellTypes.includes(cellType),
  );
  return stained && `stained_cell_type { tissue: "${stained.tissue}", cell_type: "${cellType}" }`;
}
