/**
 * @fileoverview Writes a list of names as words in a sentence.
 * @module utils/word-lists
 */

/** "A, B, and C" */
export const everyOne = new Intl.ListFormat('en', { type: 'conjunction' });

/** "A, B, or C" */
export const oneOf = new Intl.ListFormat('en', { type: 'disjunction' });
