/**
 * @fileoverview Writes a list of names as words in a sentence.
 * @module utils/word-lists
 */

/** "A, B, and C" */
export const everyOne = new Intl.ListFormat('en', { type: 'conjunction' });

/** "A, B, or C" */
export const oneOf = new Intl.ListFormat('en', { type: 'disjunction' });

/** The first `max` names, then how many are left: "A", "B", "3 more". */
export function firstOf(names: readonly string[], max: number): readonly string[] {
  const more = names.length - max;
  return more > 0 ? [...names.slice(0, max), `${more.toLocaleString('en-US')} more`] : names;
}
