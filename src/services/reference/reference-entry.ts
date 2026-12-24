/**
 * @fileoverview One entry of a reference topic, and which entries a filter keeps.
 * @module services/reference/reference-entry
 */

import { fold, foldWords } from '@/services/vocabulary/fold.js';
import { withoutPossessive } from '@/services/vocabulary/name-resolver.js';
import type { NameEntry, NameList } from '@/services/vocabulary/types.js';

export interface ReferenceEntry extends NameEntry {
  /** How many names the entry holds. */
  readonly count?: number;
  readonly description?: string;
  /** What has the name, as other tools take it. */
  readonly sources?: readonly string[];
  readonly url?: string;
}

export interface TopicContent {
  readonly entries: readonly ReferenceEntry[];
  /** The entries explain a label or a file, so their descriptions are searched too. */
  readonly explains?: true;
  /**
   * The lists other tools match a caller's name against. A name one of them accepts
   * is found here as well, however it is written.
   */
  readonly lists: readonly NameList[];
}

/** Whether a filter holds anything to look for. */
export const hasWords = (filter: string): boolean => foldWords(filter).length > 0;

/** Entries whose value, alias, or group has every word of the filter, or that a tool would read it as. */
export function filterEntries(
  { entries, explains, lists }: TopicContent,
  filter: string,
): readonly ReferenceEntry[] {
  const meant = namesMeant(lists, filter);
  const matches = wordMatcher(filter);
  return entries.filter(
    (entry) =>
      meant.has(fold(entry.value)) ||
      meant.has(fold(entry.group ?? '')) ||
      matches([
        ...namesOf(entry),
        entry.group ?? '',
        ...(explains ? [entry.description ?? ''] : []),
      ]),
  );
}

/** The same by value and alias alone, for pointing to a name in another topic. */
export function filterNames(
  { entries, lists }: TopicContent,
  filter: string,
): readonly ReferenceEntry[] {
  const meant = namesMeant(lists, filter);
  const matches = wordMatcher(filter);
  return entries.filter((entry) => meant.has(fold(entry.value)) || matches(namesOf(entry)));
}

const namesOf = ({ aliases = [], value }: ReferenceEntry) => [value, ...aliases];

/** Folded. */
const namesMeant = (lists: readonly NameList[], filter: string): ReadonlySet<string> =>
  new Set(
    lists.flatMap((list) => {
      const found = list.find(filter);
      return found ? fold(found.entry.value) : [];
    }),
  );

/**
 * Tests whether texts together have every word of a filter. A word of three letters
 * or more can stand anywhere, two letters start a word, and one letter is a word:
 * the T of `T cells` is in most names.
 */
export function wordMatcher(filter: string): (texts: readonly string[]) => boolean {
  const wanted = foldWords(withoutPossessive(filter));
  return (texts) => {
    const folded = texts.map(fold);
    const words = texts.flatMap(foldWords);
    return wanted.every((word) => {
      if (word.length === 1) return words.includes(word);
      if (word.length === 2) return words.some((other) => other.startsWith(word));
      return folded.some((text) => text.includes(word));
    });
  };
}
