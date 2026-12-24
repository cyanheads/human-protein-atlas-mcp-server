/**
 * @fileoverview The fields of HPA's search string and the values each one takes.
 * @module services/reference/field-topic
 */

import { createSearchNameList } from '@/services/vocabulary/advanced-query.js';
import type {
  DependentSlotValues,
  SearchField,
  SearchFieldSlot,
  Snapshot,
} from '@/services/vocabulary/types.js';
import {
  filterEntries,
  type ReferenceEntry,
  type TopicContent,
  wordMatcher,
} from './reference-entry.js';

const ANY = 'Any';
const MAX_NAMED_PARENTS = 5;

interface FieldValueEntry {
  readonly entry: ReferenceEntry;
  /** Parent values that accept this entry, for filtering by field + parent. */
  readonly parents: readonly string[];
}

/** The fields alone: together they list thousands of values. */
export const readFields = ({ fields }: Snapshot): TopicContent => ({
  entries: Array.from(fields.values(), describeField),
  explains: true,
  lists: [],
});

/**
 * A filter that is a field's name gives the field and all its values. Any other
 * finds fields by name and part, and then values with the field and parent they
 * belong to.
 */
export function filterFields(snapshot: Snapshot, filter: string): readonly ReferenceEntry[] {
  const { fields } = snapshot;
  const names = createSearchNameList(fields.keys());
  const named = fields.get(names.find(filter)?.entry.value ?? '');
  if (named) return [describeField(named), ...listValues(named)];
  const matches = wordMatcher(filter);
  return [
    ...filterEntries(readFields(snapshot), filter),
    ...Array.from(fields.values())
      .flatMap(fieldValueEntries)
      .filter(({ entry, parents }) => matches([entry.group ?? '', entry.value, ...parents]))
      .map(({ entry }) => entry),
  ];
}

function describeField(field: SearchField): ReferenceEntry {
  const count = field.slots.reduce((sum, slot) => sum + slotValueCount(slot), 0);
  return {
    value: field.name,
    description: field.slots.map((slot) => describeSlot(slot, field)).join('; '),
    ...(count > 0 && { count }),
  };
}

function describeSlot(slot: SearchFieldSlot, field: SearchField): string {
  const { dependent, label, multiple, values } = slot;
  const arity = multiple ? 'one or more' : 'one';
  if (values) return `${label} (${arity} of ${values.length}, checked)`;
  if (dependent) {
    const parentLabels = dependent.parents
      .map((index) => field.slots[index]?.label ?? `part ${index + 1}`)
      .join(' + ');
    return `${label} (${arity} of ${distinctValues(dependent).size}, depends on ${parentLabels}, checked)`;
  }
  return `${label} (any text, not checked)`;
}

const slotValueCount = ({ dependent, values }: SearchFieldSlot): number =>
  values ? values.length : dependent ? distinctValues(dependent).size : 0;

const listValues = (field: SearchField): ReferenceEntry[] =>
  fieldValueEntries(field).map(({ entry }) => entry);

function fieldValueEntries(field: SearchField): FieldValueEntry[] {
  return field.slots.flatMap((slot) => {
    if (slot.values) {
      return slot.values.map((value) => ({
        entry: { value, group: field.name, description: slot.label },
        parents: [],
      }));
    }
    if (slot.dependent) {
      return dependentValueEntries(field, slot.label, slot.dependent);
    }
    return [];
  });
}

function dependentValueEntries(
  field: SearchField,
  label: string,
  dependent: DependentSlotValues,
): FieldValueEntry[] {
  const parentsByValue = distinctValues(dependent);
  const nonEmptyParents = [...dependent.byParent.entries()]
    .filter(([, list]) => list.length > 0)
    .map(([parent]) => parent);
  const specificNonEmpty = nonEmptyParents.filter((parent) => !isSyntheticAny(parent));
  const parentPool = specificNonEmpty.length > 0 ? specificNonEmpty : nonEmptyParents;

  return Array.from(parentsByValue, ([value, rawParents]) => {
    const specific = rawParents.filter((parent) => !isSyntheticAny(parent));
    // Drop synthetic catch-all `Any` keys when real parents exist, except for `normal_expression`
    // Expression where `Any` carries levels (`Descending`, `Ascending`) beyond most specific cells.
    const includeAny =
      dependent.parents.length === 1 &&
      rawParents.includes(ANY) &&
      specific.length < parentPool.length &&
      field.name === 'normal_expression' &&
      label === 'Expression';
    const shown = specific.length > 0 ? (includeAny ? [ANY, ...specific] : specific) : rawParents;
    const context = formatParentList(shown, parentPool);
    return {
      entry: {
        value,
        group: field.name,
        description: context ? `${label} (${context})` : label,
      },
      parents: shown.flatMap((parent) => parent.split(';')),
    };
  });
}

function distinctValues(dependent: DependentSlotValues): Map<string, string[]> {
  const parentsByValue = new Map<string, string[]>();
  for (const [parent, list] of dependent.byParent) {
    for (const value of list) {
      const held = parentsByValue.get(value);
      if (held) held.push(parent);
      else parentsByValue.set(value, [parent]);
    }
  }
  return parentsByValue;
}

const isSyntheticAny = (parent: string): boolean => parent.split(';').includes(ANY);

const formatParent = (parent: string): string => parent.replaceAll(';', '; ');

function formatParentList(shown: readonly string[], pool: readonly string[]): string {
  if (shown.length === 0) return '';
  if (shown.length <= MAX_NAMED_PARENTS) return shown.map(formatParent).join(', ');
  const shownSet = new Set(shown);
  const missing = pool.filter((parent) => !shownSet.has(parent));
  if (missing.length === 0) return `all ${pool.length}`;
  if (missing.length <= 3) {
    return `all except ${missing.map(formatParent).join(', ')}`;
  }
  const head = shown.slice(0, 3).map(formatParent).join(', ');
  return `${head}, and ${shown.length - 3} more`;
}
