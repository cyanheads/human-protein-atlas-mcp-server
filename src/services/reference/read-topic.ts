/**
 * @fileoverview What each reference topic lists, and where else a name is when a
 * topic lacks it.
 * @module services/reference/read-topic
 */

import {
  BULK_FILES,
  CLASSIFICATION_RULES,
  type LabelText,
  LICENCES,
  RELIABILITY_LABELS,
} from '@/services/vocabulary/label-text.js';
import { createNameList, missName } from '@/services/vocabulary/name-resolver.js';
import {
  KEYWORD_TYPES,
  type NameList,
  REFERENCE_TOPICS,
  type ReferenceTopic,
  type RequestScope,
  type Snapshot,
} from '@/services/vocabulary/types.js';
import { everyOne, firstOf, oneOf } from '@/utils/word-lists.js';
import { readCancers } from './cancer-topic.js';
import { readDiseases } from './disease-topic.js';
import { filterFields, readFields } from './field-topic.js';
import { readNameTopic } from './name-topics.js';
import {
  filterEntries,
  filterNames,
  type ReferenceEntry,
  type TopicContent,
} from './reference-entry.js';
import { readSources } from './source-topic.js';

/** Every topic with entries. */
export type ListTopic = Exclude<ReferenceTopic, 'data_status'>;
/** Topics that need no data file. */
type SnapshotTopic = Exclude<ListTopic, 'diseases'>;

const SNAPSHOT_TOPICS = REFERENCE_TOPICS.filter(
  (topic): topic is SnapshotTopic => topic !== 'data_status' && topic !== 'diseases',
);

/**
 * The entries of a topic, all of them or those a filter keeps.
 *
 * @throws {McpError} `data_loading` or `data_load_failed`, for `diseases` alone.
 */
export async function readTopic(
  scope: RequestScope,
  topic: ListTopic,
  filter: string | undefined,
): Promise<{ readonly entries: readonly ReferenceEntry[]; readonly notices: readonly string[] }> {
  const content =
    topic === 'diseases' ? await readDiseases(scope) : readContent(scope.snapshot, topic);
  if (filter === undefined) return { entries: content.entries, notices: [] };
  const entries =
    topic === 'search_fields'
      ? filterFields(scope.snapshot, filter)
      : filterEntries(content, filter);
  return {
    entries,
    notices: entries.length === 0 ? describeNone(scope.snapshot, topic, content, filter) : [],
  };
}

function readContent(snapshot: Snapshot, topic: SnapshotTopic): TopicContent {
  switch (topic) {
    case 'sources':
      return readSources(snapshot);
    case 'tissues':
    case 'cell_types':
    case 'brain':
    case 'immune_cells':
    case 'cell_lines':
      return readNameTopic(snapshot, topic);
    case 'cancers':
      return readCancers();
    case 'protein_classes':
      return listNames(snapshot.names.proteinClasses);
    case 'keywords':
      return readKeywords(snapshot);
    case 'locations':
      return listNames(snapshot.names.locations);
    case 'multiplex':
      return readMultiplex(snapshot);
    case 'classification_rules':
      return explain(CLASSIFICATION_RULES);
    case 'reliability_labels':
      return explain(RELIABILITY_LABELS);
    case 'search_fields':
      return readFields(snapshot);
    case 'licences':
      return explain(LICENCES);
    case 'bulk_files':
      return explain(BULK_FILES);
  }
}

const listNames = (names: NameList): TopicContent => ({ entries: names.entries, lists: [names] });

const explain = (entries: readonly LabelText[]): TopicContent => ({
  entries,
  explains: true,
  lists: [],
});

const readKeywords = ({ names }: Snapshot): TopicContent => ({
  entries: KEYWORD_TYPES.flatMap((type) =>
    names.keywords[type].entries.map((entry) => ({ ...entry, group: type })),
  ),
  lists: Object.values(names.keywords),
});

/** A cell type once for each tissue: two testis panels can separate the same one. */
function readMultiplex({ multiplexTissues, names }: Snapshot): TopicContent {
  const pairs = multiplexTissues.flatMap(({ cellTypes, tissue }) =>
    cellTypes.map((value) => ({ value, group: tissue })),
  );
  return {
    entries: [...new Map(pairs.map((pair) => [`${pair.group};${pair.value}`, pair])).values()],
    lists: [names.multiplexCellTypes, names.multiplexTissues],
  };
}

// ── Nothing found ───────────────────────────────────────────────────────

/** Names quoted for one topic. The rest are counted. */
const MAX_QUOTED = 3;

function describeNone(
  snapshot: Snapshot,
  topic: ListTopic,
  content: TopicContent,
  filter: string,
): string[] {
  const nothing = `Nothing under ${topic} contains "${filter}".`;
  const note = content.lists.map((names) => missName(names, filter).note).find(Boolean);
  const elsewhere = SNAPSHOT_TOPICS.filter((other) => other !== topic).flatMap((other) => {
    const names = filterNames(readContent(snapshot, other), filter).map(({ value }) => value);
    return names.length > 0 ? describeHolder(other, [...new Set(names)]) : [];
  });
  if (note || elsewhere.length > 0) {
    return [
      nothing,
      ...(note ? [note] : []),
      ...elsewhere,
      // Its names are in a file, which is not read for this.
      ...(topic === 'diseases' ? [] : ['diseases was not searched.']),
    ];
  }

  const { nearest } = missName(createNameList(topic, content.entries), filter);
  return [
    nothing,
    topic === 'diseases'
      ? 'No other topic has it.'
      : 'No other topic has it, but diseases was not searched.',
    ...(nearest.length > 0 ? [`Similar names here: ${oneOf.format(nearest)}.`] : []),
  ];
}

function describeHolder(topic: ReferenceTopic, names: readonly string[]): string {
  const quoted = names.map((name) => `"${name}"`);
  return `${everyOne.format(firstOf(quoted, MAX_QUOTED))} ${names.length === 1 ? 'is' : 'are'} listed under ${topic}.`;
}

// ── How to use a topic ──────────────────────────────────────────────────

/** What a caller has to know to pass the entries on, for topics that need it said. */
export function describeTopic(snapshot: Snapshot, topic: ListTopic): string[] {
  switch (topic) {
    case 'cell_lines':
      return [
        'cancer of hpa_find_cell_lines takes groups, elevated_in of hpa_search_genes takes groups and lines, and focus takes lines alone. A group as filter lists its lines.',
      ];
    case 'cancers':
      return [
        'A cancer stands for all labels in its group, and a label for that tumor type alone.',
      ];
    case 'multiplex':
      return [
        'Pass one to hpa_search_genes as stained_cell_type, with its group as the tissue.',
        describeMultiplexNames(snapshot),
      ];
    case 'search_fields':
      return [
        "Write field:value in advanced_query, with ; between parts and a comma between values of one part. A field's name as filter lists its values.",
        ...(snapshot.release.version === snapshot.dependentOptionsRelease.version
          ? []
          : [
              `Dependent search values are from release ${snapshot.dependentOptionsRelease.version} and HPA now serves ${snapshot.release.version}, so some may have changed.`,
            ]),
      ];
    default:
      return [];
  }
}

function describeMultiplexNames({ multiplexRelease, release }: Snapshot): string {
  const names = `Multiplex names are from release ${multiplexRelease.version}`;
  return release.version === multiplexRelease.version
    ? `${names}.`
    : `${names} and HPA now serves ${release.version}, so some may have changed.`;
}
