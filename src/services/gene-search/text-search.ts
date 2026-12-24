/**
 * @fileoverview Finds genes by the words of their symbol, synonyms, and description,
 * and says how well each one fits.
 * @module services/gene-search/text-search
 */

import { cutsNumber, fold, splitWords } from '@/services/vocabulary/fold.js';
import type { Snapshot } from '@/services/vocabulary/types.js';

/** Where a gene fits a query, best first. */
const FITS = [
  'symbol',
  'synonym',
  'whole description',
  'start of symbol',
  'names',
  // Some words in the description, or the start of a longer number in a name.
  'anywhere',
] as const;
type Fit = (typeof FITS)[number];

/** Fits up to this one are of the query as a whole. The others are of its words. */
const LAST_WHOLE_FIT = FITS.indexOf('start of symbol');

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

/** A query in one spelling. */
interface Wording {
  readonly key: string;
  readonly words: readonly string[];
}

/** HPA writes American English. Only what no symbol holds is changed: AEBP1 is not EBP1. */
const toAmerican = (word: string): string =>
  word
    .replace(/aem/g, 'em')
    .replace(/oe(?=str|soph|dem)/g, 'e')
    .replace(/foet/g, 'fet')
    .replace(/(?<=[a-z]{3})our/g, 'or')
    .replace(/sulph/g, 'sulf')
    .replace(/signalling/g, 'signaling');

/**
 * Finds the genes that have every word of a query, each at the start of one of their
 * own words. A plural also finds its singular, and British spelling American.
 *
 * @returns How well each gene fits, by Ensembl ID: 0 is best.
 */
export function searchText(snapshot: Snapshot, query: string): ReadonlyMap<string, number> {
  const found = new Map<string, number>();
  const words = splitWords(query);
  if (words.length === 0) return found;
  const wordings: Wording[] = [{ key: fold(query), words }];
  const american = words.map(toAmerican);
  if (american.some((word, index) => word !== words[index])) {
    wordings.push({ key: american.join(''), words: american });
  }
  for (const text of textsOf(snapshot)) {
    const fits = wordings.flatMap((wording) => fitOf(text, wording) ?? []);
    if (fits.length > 0) {
      found.set(text.ensemblId, Math.min(...fits.map((fit) => FITS.indexOf(fit))));
    }
  }
  return found;
}

function fitOf(
  { description, names, symbol, synonyms }: GeneText,
  { key, words }: Wording,
): Fit | undefined {
  if (symbol === key) return 'symbol';
  if (synonyms.includes(` ${key} `)) return 'synonym';
  if (description === spaced(words)) return 'whole description';
  if (symbol.startsWith(key) && !cutsNumber(symbol, key)) return 'start of symbol';
  if (startsNameIn(names, key) || words.every((word) => startsNameIn(names, word))) return 'names';
  const isFound = words.every(
    (word) => startsWordIn(names, word) || startsWordIn(description, word),
  );
  return isFound ? 'anywhere' : undefined;
}

const LETTER = /^\p{L}$/u;

/** One letter has to be a word of its own: the E of E-cadherin starts too many others. */
const startsWordIn = (text: string, word: string): boolean =>
  text.includes(LETTER.test(word) ? ` ${word} ` : ` ${word}`) ||
  (word.length > 3 && word.endsWith('s') && text.includes(` ${word.slice(0, -1)} `));

/** The same, and one of those words doesn't go on inside a number. */
const startsNameIn = (text: string, word: string): boolean =>
  startsWordIn(text, word) &&
  (!/\d$/.test(word) ||
    text.split(' ').some((other) => other.startsWith(word) && !cutsNumber(other, word)));

/**
 * What to say about a query that reads as one name, such as α-SMA, when the genes
 * found only have its parts. Undefined for any other query, and for one without genes.
 */
export function describeLooseFits(
  query: string,
  fits: ReadonlyMap<string, number>,
): string | undefined {
  const isOneName = !/\s/.test(query.trim()) && splitWords(query).length > 1;
  if (!isOneName || fits.size === 0) return;
  if (Array.from(fits.values()).some((fit) => fit <= LAST_WHOLE_FIT)) return;
  return `No gene has "${query}" as its symbol, a synonym, or its full name; these only have its parts. If you know the gene symbol, pass it in genes.`;
}
