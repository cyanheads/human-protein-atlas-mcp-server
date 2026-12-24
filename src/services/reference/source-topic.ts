/**
 * @fileoverview The expression sources, with the inputs that accept each one and
 * the topic that lists its names.
 * @module services/reference/source-topic
 */

import {
  CLASS_SOURCES,
  LIMIT_SOURCES,
  SOURCES,
  type Source,
  VALUE_SOURCES,
} from '@/services/vocabulary/sources.js';
import type { NameList, Snapshot } from '@/services/vocabulary/types.js';
import type { ReferenceEntry, TopicContent } from './reference-entry.js';

const everyOne = new Intl.ListFormat('en', { type: 'conjunction' });

const has = (sources: readonly Source[], source: Source): boolean => sources.includes(source);

export const readSources = (snapshot: Snapshot): TopicContent => ({
  entries: [...new Set<Source>([...VALUE_SOURCES, ...CLASS_SOURCES])].map((source) =>
    describeSource(snapshot, source),
  ),
  explains: true,
  lists: [],
});

function describeSource({ names }: Snapshot, source: Source): ReferenceEntry {
  const { description, unit } = SOURCES[source];
  const values: Readonly<Partial<Record<Source, NameList>>> = names.values;
  const classes: Readonly<Partial<Record<Source, NameList>>> = names.classes;
  const held = values[source] ?? classes[source];
  const filters = [
    ...(has(CLASS_SOURCES, source) ? ['elevated_in'] : []),
    ...(has(LIMIT_SOURCES, source) ? ['value_limits'] : []),
  ];
  const accepted = [
    ...(values[source] ? ['hpa_get_expression'] : []),
    ...(filters.length > 0 ? [`${everyOne.format(filters)} of hpa_search_genes`] : []),
  ];
  return {
    value: source,
    description: [
      `${description}.`,
      `Unit: ${unit}.`,
      values[source] ? undefined : 'Holds classes and no values of its own.',
      `Accepted by ${accepted.join(', and by ')}.`,
      held && `Names: topic ${held.topic}.`,
    ]
      .filter((sentence) => sentence !== undefined)
      .join(' '),
    ...(held && { count: held.entries.length }),
  };
}
