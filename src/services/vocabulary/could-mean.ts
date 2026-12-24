/**
 * @fileoverview Whether a disease or cancer HPA doesn't hold is worth answering with
 * one it does: they have to share more than a word like cancer.
 * @module services/vocabulary/could-mean
 */

import { editDistance } from './edit-distance.js';
import { splitWords } from './fold.js';
import type { NameMiss } from './types.js';

/** Words that names of unrelated diseases share. */
const GENERAL_WORDS = new Set([
  'acute',
  'adenocarcinoma',
  'cancer',
  'carcinoma',
  'cell',
  'chronic',
  'disease',
  'disorder',
  'infection',
  'large',
  'long',
  'multiple',
  'pediatric',
  'related',
  'small',
  'squamous',
  'syndrome',
  'tumor',
  'tumour',
  'type',
]);

const MAX_TYPOS = 2;
/** As in ovary and ovarian. */
const SHARED_START = 4;

/**
 * A miss on a disease or cancer with only the names that could be meant. The names
 * that come with a note were chosen by hand and stay.
 */
export const keepCouldMean = (miss: NameMiss): NameMiss =>
  miss.note === undefined
    ? { ...miss, nearest: miss.nearest.filter((name) => couldMean(miss.value, name)) }
    : miss;

/** Whether two names have a word in common that says which disease it is. */
function couldMean(asked: string, name: string): boolean {
  const own = tellingWords(name);
  return tellingWords(asked).some((word) =>
    own.some(
      (other) =>
        word.slice(0, SHARED_START) === other.slice(0, SHARED_START) ||
        editDistance(word, other, MAX_TYPOS) !== undefined,
    ),
  );
}

/** Not as singulars, which would leave two letters of CNS. */
const tellingWords = (name: string): string[] =>
  splitWords(name).filter((word) => word.length > MAX_TYPOS && !GENERAL_WORDS.has(word));
