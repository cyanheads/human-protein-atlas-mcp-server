/**
 * @fileoverview The form names are compared in.
 * @module services/vocabulary/fold
 */

const GREEK_LETTERS: ReadonlyMap<string, string> = new Map([
  ['α', 'alpha'],
  ['β', 'beta'],
  ['γ', 'gamma'],
  ['δ', 'delta'],
  ['ε', 'epsilon'],
  ['ζ', 'zeta'],
  ['η', 'eta'],
  ['θ', 'theta'],
  ['ι', 'iota'],
  ['κ', 'kappa'],
  ['λ', 'lambda'],
  ['μ', 'mu'],
  ['ν', 'nu'],
  ['ξ', 'xi'],
  ['ο', 'omicron'],
  ['π', 'pi'],
  ['ρ', 'rho'],
  ['σ', 'sigma'],
  ['ς', 'sigma'],
  ['τ', 'tau'],
  ['υ', 'upsilon'],
  ['φ', 'phi'],
  ['χ', 'chi'],
  ['ψ', 'psi'],
  ['ω', 'omega'],
]);

const PLAIN = /^[\da-z]*$/;
const GREEK = /[α-ω]/g;

/** Letters, digits, and `+` only: no accents, case, spaces, or punctuation; Greek letters spelled out. */
export function fold(text: string): string {
  const lower = text.toLowerCase();
  // True of most gene names, and a snapshot folds 60,000 of them.
  if (PLAIN.test(lower)) return lower;
  return text
    .normalize('NFKD')
    .toLowerCase()
    .replace(GREEK, (letter) => GREEK_LETTERS.get(letter) ?? letter)
    .replace(/[^\p{L}\p{N}+]/gu, '');
}

/** The words of a name, each folded as it stands. */
export const splitWords = (text: string): string[] =>
  text
    .split(/[^\p{L}\p{M}\p{N}+]+/u)
    .map(fold)
    .filter((word) => word !== '');

/**
 * The folded words of a name, for finding names that share one: a plural as its
 * singular, and `CD8+` as `cd8`.
 */
export const foldWords = (text: string): string[] =>
  splitWords(text)
    .map((word) => word.replace(/\++$/, '').replace(/(?<=..)s$/, ''))
    .filter((word) => word !== '');

/** Whether a name goes on with a digit where a text ends in one: CD33 is no kind of CD3. */
export const cutsNumber = (name: string, text: string): boolean =>
  /\d$/.test(text) && name.startsWith(text) && /^\d/.test(name.slice(text.length));
