/**
 * @fileoverview Tissues, cell types, brain regions, immune cells, and cell lines
 * over all sources, with the group HPA classes each under.
 * @module services/reference/name-topics
 */

import { CLASS_GROUPS } from '@/services/vocabulary/class-groups.js';
import { fold } from '@/services/vocabulary/fold.js';
import { groupMembers } from '@/services/vocabulary/places.js';
import {
  CLASS_SOURCES,
  type ClassSource,
  type Source,
  VALUE_SOURCES,
} from '@/services/vocabulary/sources.js';
import type { NameEntry, NameList, Snapshot } from '@/services/vocabulary/types.js';
import type { ReferenceEntry, TopicContent } from './reference-entry.js';

export type NameTopic = 'brain' | 'cell_lines' | 'cell_types' | 'immune_cells' | 'tissues';

const SOURCES_IN_ORDER: readonly Source[] = [
  ...new Set<Source>([...VALUE_SOURCES, ...CLASS_SOURCES]),
];

const everyOne = new Intl.ListFormat('en', { type: 'conjunction' });

/** A name with what each source says about it. */
interface MergedName {
  readonly aliases: Set<string>;
  /** Class sources that hold it as a class of its own. */
  readonly classedAlone: Set<Source>;
  /** The group it is classed under, by source. */
  readonly groups: Map<Source, string>;
  /** Sources that hold a value under it, which is what focus takes. */
  readonly measured: Set<Source>;
  /** For a class group: the names inside it, by source. */
  readonly members: Map<Source, readonly string[]>;
  readonly sources: Set<Source>;
  /** As the first source spells it: some capitalize a name that others don't. */
  readonly value: string;
}

export function readNameTopic(snapshot: Snapshot, topic: NameTopic): TopicContent {
  const holders = SOURCES_IN_ORDER.flatMap((source) =>
    listsOf(snapshot, source).flatMap((holder) =>
      holder.names.topic === topic ? { source, ...holder } : [],
    ),
  );
  const merged = new Map<string, MergedName>();
  for (const { isClassList, names, source } of holders) {
    for (const entry of names.entries) {
      const name = mergedName(merged, keyOf(names, entry.value), entry);
      name.sources.add(source);
      if (!isClassList) name.measured.add(source);
      for (const alias of entry.aliases ?? []) name.aliases.add(alias);
    }
  }
  for (const { isClassList, names, source } of holders) {
    if (isClassList) addClasses(snapshot, source as ClassSource, names, merged);
  }
  return {
    entries: [...merged.values()].sort(groupsFirst).map(describeName),
    lists: holders.map(({ names }) => names),
  };
}

interface Holder {
  readonly isClassList: boolean;
  readonly names: NameList;
}

/** Every list of names that some input is matched against in a source. */
function listsOf({ names }: Snapshot, source: Source): Holder[] {
  const values: Readonly<Partial<Record<Source, NameList>>> = names.values;
  const classes: Readonly<Partial<Record<Source, NameList>>> = names.classes;
  return [
    ...(values[source] ? [{ names: values[source], isClassList: false }] : []),
    ...(source === 'tissue_protein_ihc'
      ? [{ names: names.stainedCellTypes, isClassList: false }]
      : []),
    ...(classes[source] ? [{ names: classes[source], isClassList: true }] : []),
  ];
}

/** Folded, except where a list has two names with one folded form, such as TT and T.T. */
const keyOf = (names: NameList, value: string): string =>
  names.find(fold(value)) ? fold(value) : value;

function mergedName(
  merged: Map<string, MergedName>,
  key: string,
  { value }: NameEntry,
): MergedName {
  const name = merged.get(key) ?? {
    value,
    aliases: new Set(),
    classedAlone: new Set(),
    groups: new Map(),
    measured: new Set(),
    members: new Map(),
    sources: new Set(),
  };
  merged.set(key, name);
  return name;
}

function addClasses(
  snapshot: Snapshot,
  source: ClassSource,
  names: NameList,
  merged: ReadonlyMap<string, MergedName>,
): void {
  for (const { group, value } of names.entries) {
    const name = merged.get(keyOf(names, value));
    if (!name) continue;
    if (group === undefined) name.classedAlone.add(source);
    const members = groupMembers(snapshot, source, value);
    if (members.length === 0) continue;
    name.members.set(source, members);
    for (const member of members) merged.get(keyOf(names, member))?.groups.set(source, value);
  }
}

function describeName(name: MergedName): ReferenceEntry {
  const [group] = name.groups.values();
  const description = name.members.size > 0 ? describeGroup(name) : describeClasses(name);
  const lines = name.members.get('cell_line_rna')?.length;
  return {
    value: name.value,
    ...(name.aliases.size > 0 && { aliases: [...name.aliases] }),
    ...(description !== undefined && { description }),
    ...(group !== undefined && { group }),
    ...(lines !== undefined && { count: lines }),
    sources: [...name.sources],
  };
}

function describeGroup({ measured, members }: MergedName): string {
  if (members.has('cell_line_rna')) return 'Group of cell lines.';
  const inSources = Array.from(members, ([source, names]) => {
    const own = hasOwnClasses(source) ? ', each also classed on its own among neurons alone' : '';
    return `${everyOne.format(names)} in ${source}${own}`;
  });
  const focus =
    measured.size > 0
      ? `focus takes it in ${everyOne.format(measured)} alone`
      : 'focus does not take it';
  return `Group of ${inSources.join('; ')}. Accepted there by elevated_in and value_limits of hpa_search_genes; ${focus}.`;
}

const hasOwnClasses = (source: Source): boolean =>
  CLASS_GROUPS[source]?.some(({ membersHaveClasses }) => membersHaveClasses) ?? false;

/** Only for a name that one source classes in a group and another on its own. */
function describeClasses({ classedAlone, groups }: MergedName): string | undefined {
  const alone = [...classedAlone].filter((source) => !groups.has(source));
  const [group] = groups.values();
  if (group === undefined || alone.length === 0) return;
  return `Classed under ${group} in ${everyOne.format(groups.keys())}, and on its own in ${everyOne.format(alone)}.`;
}

/** Groups, then the rest, each in alphabetical order whatever the letter case. */
function groupsFirst(a: MergedName, b: MergedName): number {
  const [one, other] = [a.value.toLowerCase(), b.value.toLowerCase()];
  return (
    Number(b.members.size > 0) - Number(a.members.size > 0) ||
    (one < other ? -1 : one > other ? 1 : 0)
  );
}
