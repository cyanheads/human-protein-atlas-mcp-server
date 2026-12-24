/**
 * @fileoverview Genes by folded symbol, synonym, and description and by UniProt
 * accession, and the symbols closest to a misspelled one.
 * @module services/vocabulary/gene-index
 */

import { editDistance } from './edit-distance.js';
import { cutsNumber, fold } from './fold.js';
import type { GeneEntry, Snapshot } from './types.js';

export interface GeneIndex {
  /** By accession, in capitals. */
  readonly accessions: GeneLookup;
  /** By antibody ID: the genes HPA reads the antibody for. */
  readonly antibodies: GeneLookup;
  /** HPA describes a gene by its protein's full name. */
  readonly descriptions: GeneLookup;
  /** Up to three symbols close to a text that names no gene. */
  nearestSymbols(text: string): string[];
  readonly symbols: GeneLookup;
  readonly synonyms: GeneLookup;
}

/** Every gene under a key, each once. */
export interface GeneLookup {
  get(key: string): readonly GeneEntry[];
}

const NONE: readonly GeneEntry[] = [];

/** Most keys lead to one gene, which is stored without a list around it. */
class GeneMap implements GeneLookup {
  readonly #genes = new Map<string, GeneEntry | GeneEntry[]>();

  add(key: string, gene: GeneEntry): void {
    const held = this.#genes.get(key);
    if (held === undefined) this.#genes.set(key, gene);
    else if (Array.isArray(held)) {
      if (!held.includes(gene)) held.push(gene);
    } else if (held !== gene) this.#genes.set(key, [held, gene]);
  }

  get(key: string): readonly GeneEntry[] {
    const held = this.#genes.get(key);
    if (held === undefined) return NONE;
    return Array.isArray(held) ? held : [held];
  }
}

const indexes = new WeakMap<Snapshot, GeneIndex>();

/** Builds the index of a snapshot on first use. */
export function geneIndexOf(snapshot: Snapshot): GeneIndex {
  const built = indexes.get(snapshot);
  if (built) return built;

  const symbols = new GeneMap();
  const synonyms = new GeneMap();
  const accessions = new GeneMap();
  for (const gene of snapshot.genes.values()) {
    symbols.add(fold(gene.symbol), gene);
    for (const synonym of gene.synonyms) synonyms.add(fold(synonym), gene);
    for (const accession of gene.uniprot) accessions.add(accession, gene);
  }
  let antibodies: GeneMap | undefined;
  let descriptions: GeneMap | undefined;
  const index: GeneIndex = {
    symbols,
    synonyms,
    accessions,
    // Both built when first asked for: most calls name genes by symbol.
    get antibodies() {
      antibodies ??= indexAntibodies(snapshot);
      return antibodies;
    },
    get descriptions() {
      descriptions ??= indexDescriptions(snapshot);
      return descriptions;
    },
    nearestSymbols: createSymbolSearch(
      new Set(Array.from(snapshot.genes.values(), ({ symbol }) => symbol)),
    ),
  };
  indexes.set(snapshot, index);
  return index;
}

function indexAntibodies(snapshot: Snapshot): GeneMap {
  const antibodies = new GeneMap();
  for (const gene of snapshot.genes.values()) {
    for (const antibody of gene.antibodies) antibodies.add(antibody, gene);
  }
  return antibodies;
}

function indexDescriptions(snapshot: Snapshot): GeneMap {
  const descriptions = new GeneMap();
  for (const gene of snapshot.genes.values()) descriptions.add(fold(gene.description), gene);
  return descriptions;
}

const MAX_NEAREST = 3;

/** Two edits, or one in a short text, where two would reach most other short symbols. */
const editsAllowed = (length: number) => (length < 3 ? 0 : length < 5 ? 1 : 2);

/** One bit per letter and digit, some shared: enough to rule most symbols out. */
function characterMask(text: string): number {
  let mask = 0;
  for (let index = 0; index < text.length; index++) mask |= 1 << (text.charCodeAt(index) % 31);
  return mask;
}

function countBits(bits: number): number {
  let count = 0;
  for (let rest = bits; rest !== 0; rest &= rest - 1) count++;
  return count;
}

function createSymbolSearch(symbols: Iterable<string>): GeneIndex['nearestSymbols'] {
  const known = Array.from(symbols, (symbol) => {
    const upper = symbol.toUpperCase();
    return { symbol, upper, mask: characterMask(upper) };
  });
  return (input) => {
    const text = input.trim().toUpperCase();
    const allowed = editsAllowed(text.length);
    if (allowed === 0) return [];
    const mask = characterMask(text);
    const close: { edits: number; symbol: string; upper: string }[] = [];
    // A plain loop: a list of 1,000 unknown names passes over every symbol 1,000 times.
    for (const candidate of known) {
      if (Math.abs(candidate.upper.length - text.length) > allowed) continue;
      // An edit changes at most two of the characters present.
      if (countBits(candidate.mask ^ mask) > allowed * 2) continue;
      const edits = editDistance(text, candidate.upper, allowed);
      if (edits !== undefined) {
        close.push({ symbol: candidate.symbol, upper: candidate.upper, edits });
      }
    }
    return (
      close
        // People get the start of a symbol right more often than its end.
        .sort(
          (a, b) =>
            a.edits - b.edits ||
            sharedStart(b.upper, text) - sharedStart(a.upper, text) ||
            Number(cutsNumber(a.upper, text)) - Number(cutsNumber(b.upper, text)) ||
            (a.symbol < b.symbol ? -1 : 1),
        )
        .slice(0, MAX_NEAREST)
        .map(({ symbol }) => symbol)
    );
  };
}

function sharedStart(one: string, other: string): number {
  let length = 0;
  while (length < other.length && one[length] === other[length]) length++;
  return length;
}
