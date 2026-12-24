/**
 * @fileoverview The fields of HPA's search string and the values each one takes.
 * @module services/reference/field-topic
 */

import { createNameList } from '@/services/vocabulary/name-resolver.js';
import type { SearchField, SearchFieldSlot, Snapshot } from '@/services/vocabulary/types.js';
import {
  filterEntries,
  type ReferenceEntry,
  type TopicContent,
  wordMatcher,
} from './reference-entry.js';

/** The fields alone: together they list thousands of values. */
export const readFields = ({ fields }: Snapshot): TopicContent => ({
  entries: Array.from(fields.values(), describeField),
  explains: true,
  lists: [],
});

/**
 * A filter that is a field's name gives the field and all its values. Any other
 * finds fields by name and part, and then values with the field they belong to.
 */
export function filterFields(snapshot: Snapshot, filter: string): readonly ReferenceEntry[] {
  const { fields } = snapshot;
  const names = createNameList(
    'search_fields',
    Array.from(fields.keys(), (value) => ({ value })),
  );
  const named = fields.get(names.find(filter)?.entry.value ?? '');
  if (named) return [describeField(named), ...listValues(named)];
  const matches = wordMatcher(filter);
  return [
    ...filterEntries(readFields(snapshot), filter),
    ...Array.from(fields.values())
      .flatMap(listValues)
      .filter(({ value }) => matches([value])),
  ];
}

function describeField({ name, slots }: SearchField): ReferenceEntry {
  const count = slots.reduce((sum, { values }) => sum + (values?.length ?? 0), 0);
  return {
    value: name,
    description: slots.map(describeSlot).join('; '),
    ...(count > 0 && { count }),
  };
}

const describeSlot = ({ label, multiple, values }: SearchFieldSlot): string =>
  values
    ? `${label} (${multiple ? 'one or more' : 'one'} of ${values.length}, checked)`
    : `${label} (any text, not checked)`;

const listValues = ({ name, slots }: SearchField): ReferenceEntry[] =>
  slots.flatMap(({ label, values = [] }) =>
    values.map((value) => ({ value, group: name, description: label })),
  );
