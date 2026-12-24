/**
 * @fileoverview The lists of accepted names, derived from a release's search form
 * and columns with the groups and aliases written by hand.
 * @module services/vocabulary/snapshot-names
 */

import { CLASS_GROUPS } from './class-groups.js';
import { DATASET_TISSUES } from './dataset-tissues.js';
import { fold } from './fold.js';
import { withAlias, withAliases } from './name-aliases.js';
import { createNameList } from './name-resolver.js';
import {
  CLASS_FIELDS,
  CLASS_SOURCES,
  type ClassSource,
  FILE_SOURCES,
  LIVE_SOURCES,
  type Source,
  type ValueSource,
} from './sources.js';
import {
  KEYWORD_TYPES,
  type KeywordType,
  type MultiplexTissue,
  type NameEntry,
  type NameList,
  type ReferenceTopic,
  type SearchField,
  type Snapshot,
  type SnapshotNames,
  type ValueColumn,
} from './types.js';
import { numberedNames } from './value-columns.js';

/** Matches every name in a field, so it is no name itself. */
const ANY = 'Any';

export interface NameFacts {
  readonly fields: ReadonlyMap<string, SearchField>;
  readonly keywords: Readonly<Record<KeywordType, readonly string[]>>;
  readonly multiplexTissues: readonly MultiplexTissue[];
  readonly valueColumns: Snapshot['valueColumns'];
}

/** The names a field's part accepts, without the one for all of them. */
export const listedNames = (
  fields: ReadonlyMap<string, SearchField>,
  field: string,
  slot = 0,
): readonly string[] =>
  (fields.get(field)?.slots[slot]?.values ?? []).filter((value) => value !== ANY);

export function buildNames(facts: NameFacts): SnapshotNames {
  const { fields, keywords, multiplexTissues, valueColumns } = facts;

  const values = Object.fromEntries([
    ...LIVE_SOURCES.map((source) => [
      source,
      valueNames(
        source,
        valueColumns[source].map(({ name }) => name),
        numberedNames(valueColumns[source]),
      ),
    ]),
    ...FILE_SOURCES.map((source) => [source, valueNames(source, DATASET_TISSUES[source])]),
  ]) as Record<ValueSource, NameList>;

  return {
    values,
    classes: Object.fromEntries(
      CLASS_SOURCES.map((source) => [source, classNames(source, facts, values)]),
    ) as Record<ClassSource, NameList>,
    keywords: Object.fromEntries(
      KEYWORD_TYPES.map((type) => [
        type,
        listOf('keywords', keywords[type], `${type.replaceAll('_', ' ')} keywords`),
      ]),
    ) as Record<KeywordType, NameList>,
    locations: listOf('locations', listedNames(fields, 'subcell_location'), 'places in the cell'),
    proteinClasses: listOf(
      'protein_classes',
      listedNames(fields, 'protein_class'),
      'protein classes',
    ),
    multiplexTissues: listOf(
      'multiplex',
      multiplexTissues.map(({ tissue }) => tissue),
      'tissues with multiplex staining',
    ),
    multiplexCellTypes: listOf(
      'multiplex',
      multiplexTissues.flatMap(({ cellTypes }) => cellTypes),
      'cell types that multiplex staining separates',
    ),
    stainedCellTypes: listOf(
      'cell_types',
      valueColumns.tissue_protein_ihc.flatMap(({ cellType }) => cellType ?? []),
      'stained cell types',
    ),
  };
}

const listOf = (
  topic: ReferenceTopic,
  names: Iterable<string>,
  kind: string,
  numbered?: ReadonlyMap<string, readonly string[]>,
): NameList => {
  const entries = withAliases(new Set(names)).map((entry) => withNumbered(entry, numbered));
  return createNameList(topic, entries, `${entries.length.toLocaleString('en-US')} ${kind}`);
};

/** Accepts `skin 1` for skin, as a header spells it. */
function withNumbered(
  entry: NameEntry,
  numbered: ReadonlyMap<string, readonly string[]> | undefined,
): NameEntry {
  const names = numbered?.get(fold(entry.value));
  return names ? { ...entry, aliases: [...(entry.aliases ?? []), ...names] } : entry;
}

/** The reference topic and the kind of names of each source. */
const NAME_KINDS: Readonly<Record<Source, readonly [topic: ReferenceTopic, kind: string]>> = {
  tissue_rna: ['tissues', 'tissues of tissue_rna'],
  tissue_rna_hpa: ['tissues', 'tissues of tissue_rna_hpa'],
  tissue_rna_gtex: ['tissues', 'tissue groups of tissue_rna_gtex'],
  tissue_rna_fantom: ['tissues', 'tissues of tissue_rna_fantom'],
  cell_type_rna: ['cell_types', 'single-cell types'],
  brain_region_rna: ['brain', 'brain regions'],
  brain_cell_type_rna: ['brain', 'brain cell types'],
  immune_cell_rna: ['immune_cells', 'immune cells'],
  cell_line_rna: ['cell_lines', 'cell lines'],
  tissue_protein_ms: ['tissues', 'tissues of tissue_protein_ms'],
  cell_type_protein_ms: ['cell_types', 'cell types of cell_type_protein_ms'],
  tissue_protein_ihc: ['tissues', 'stained tissues'],
  cell_type_group_rna: ['cell_types', 'single-cell type groups'],
  immune_lineage_rna: ['immune_cells', 'immune lineages'],
  cancer_rna: ['cancers', 'cancers of cancer_rna'],
};

const valueNames = (
  source: ValueSource,
  names: readonly string[],
  numbered?: ReadonlyMap<string, readonly string[]>,
): NameList => listOf(NAME_KINDS[source][0], names, NAME_KINDS[source][1], numbered);

/**
 * What `elevated_in` accepts for a source: its classes, then the names inside a
 * group that have no class of their own.
 */
function classNames(
  source: ClassSource,
  { fields, valueColumns }: NameFacts,
  values: Readonly<Partial<Record<Source, NameList>>>,
): NameList {
  const { field, neurons } = CLASS_FIELDS[source];
  const classes = listedNames(fields, field);
  const known = new Set(classes.map(fold));
  const own = [
    ...classes,
    ...(neurons ? listedNames(fields, neurons.field).filter((name) => !known.has(fold(name))) : []),
  ];
  const members: NameEntry[] =
    source === 'cell_line_rna'
      ? valueColumns.cell_line_rna.map(({ name, group }) => ({
          value: name,
          ...(group !== undefined && { group }),
        }))
      : (CLASS_GROUPS[source] ?? []).flatMap(({ group, members, membersHaveClasses }) =>
          membersHaveClasses
            ? []
            : members
                .filter((name) => values[source]?.find(name)?.how === 'exact')
                .map((value) => ({ value, group })),
        );

  const [topic, kind] = NAME_KINDS[source];
  const columns: Readonly<Partial<Record<Source, readonly ValueColumn[]>>> = valueColumns;
  const numbered = numberedNames(columns[source] ?? []);
  const entries = [...own.map((value) => ({ value })), ...members].map((entry) =>
    withNumbered(withAlias(entry), numbered),
  );
  return createNameList(
    topic,
    entries,
    `${entries.length.toLocaleString('en-US')} ${members.length > 0 ? `${kind} and their groups` : kind}`,
  );
}
