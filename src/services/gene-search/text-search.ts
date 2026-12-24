/**
 * @fileoverview Finds genes by the words of their symbol, synonyms, and description,
 * and says how well each one fits.
 * @module services/gene-search/text-search
 */

import { fold, splitWords } from '@/services/vocabulary/fold.js';
import type { Snapshot } from '@/services/vocabulary/types.js';

/** Where a gene fits a query, best first. */
const FITS = [
  'symbol',
  'synonym',
  'whole description',
  'start of symbol',
  'names',
  'description',
] as const;
type Fit = (typeof FITS)[number];

/** A gene's folded words, each list as one text with a space around every word. */
interface GeneText {
  readonly description: string;
  readonly ensemblId: string;
  /** The words of the symbol and synonyms, and each of them whole: `pd l1 pdl1`. */
  readonly names: string;
  readonly symbol: string;
  /** Each synonym whole. */
  readonly synonyms: string;
}

const texts = new WeakMap<Snapshot, readonly GeneText[]>();

const spaced = (words: readonly string[]): string => ` ${words.join(' ')} `;

/** Reads a snapshot's names on first use. */
function textsOf(snapshot: Snapshot): readonly GeneText[] {
  const read = texts.get(snapshot);
  if (read) return read;
  const made = Array.from(
    snapshot.genes.values(),
    ({ description, ensemblId, symbol, synonyms }): GeneText => ({
      ensemblId,
      symbol: fold(symbol),
      synonyms: spaced(synonyms.map(fold)),
      names: spaced([symbol, ...synonyms].flatMap((name) => [fold(name), ...splitWords(name)])),
      description: spaced(splitWords(description)),
    }),
  );
  texts.set(snapshot, made);
  return made;
}

/**
 * Finds the genes that have every word of a query, each at the start of one of their
 * own words. A plural also finds its singular.
 *
 * @returns How well each gene fits, by Ensembl ID: 0 is best.
 */
export function searchText(snapshot: Snapshot, query: string): ReadonlyMap<string, number> {
  const key = fold(query);
  const words = splitWords(query);
  const found = new Map<string, number>();
  if (key === '') return found;
  for (const text of textsOf(snapshot)) {
    const fit = fitOf(text, key, words);
    if (fit) found.set(text.ensemblId, FITS.indexOf(fit));
  }
  return found;
}

function fitOf(
  { description, names, symbol, synonyms }: GeneText,
  key: string,
  words: readonly string[],
): Fit | undefined {
  if (symbol === key) return 'symbol';
  if (synonyms.includes(` ${key} `)) return 'synonym';
  if (description === spaced(words)) return 'whole description';
  if (symbol.startsWith(key)) return 'start of symbol';
  if (names.includes(` ${key}`) || words.every((word) => startsWordOf(names, word))) return 'names';
  const isFound = words.every(
    (word) => startsWordOf(names, word) || startsWordOf(description, word),
  );
  return isFound ? 'description' : undefined;
}

const startsWordOf = (text: string, word: string): boolean =>
  text.includes(` ${word}`) ||
  (word.length > 3 && word.endsWith('s') && text.includes(` ${word.slice(0, -1)} `));
