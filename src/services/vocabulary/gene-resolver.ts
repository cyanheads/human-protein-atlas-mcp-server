/**
 * @fileoverview Symbols, synonyms, protein names, Ensembl IDs, and UniProt
 * accessions to genes.
 * @module services/vocabulary/gene-resolver
 */

import { invalidParams } from '@cyanheads/mcp-ts-core/errors';
import { everyOne, firstOf, oneOf } from '@/utils/word-lists.js';
import { fold } from './fold.js';
import { type GeneIndex, geneIndexOf } from './gene-index.js';
import type {
  GeneCandidate,
  GeneEntry,
  GeneMiss,
  GeneResolution,
  ResolvedGene,
  Snapshot,
} from './types.js';

/** Genes listed for one name. A name that fits more says nothing about which is meant. */
const MAX_MATCHES = 20;

/** Names of one list that are compared with every symbol, to suggest close ones. */
const MAX_COMPARED = 100;

export interface ResolveGenesOptions {
  /** Reject deduplicated names past this ceiling with `InvalidParams` before matching. */
  readonly max?: number;
  /** Split comma-separated entries unless the whole entry names a comma-containing description. Default true. */
  readonly split?: boolean;
}

/**
 * Finds the genes a list of names means. A name that fits several genes is a
 * candidate: none is chosen.
 *
 * @throws {McpError} `InvalidParams` when `options.max` is set and the deduplicated
 *   input count after comma splitting exceeds it.
 */
export function resolveGenes(
  snapshot: Snapshot,
  inputs: readonly string[],
  options?: ResolveGenesOptions,
): GeneResolution {
  const index = geneIndexOf(snapshot);
  const split = options?.split ?? true;
  const max = options?.max;
  const seen = new Set<string>();
  for (const entry of inputs) {
    if (split && entry.includes(',')) {
      const parts = entry
        .split(',')
        .map((part) => part.trim())
        .filter((part) => part !== '');
      if (parts.length >= 2 && !isCommaDescription(index, entry)) {
        for (const part of parts) seen.add(part);
        continue;
      }
    }
    seen.add(entry);
  }
  if (max !== undefined && seen.size > max) {
    throw invalidParams(
      `genes: ${seen.size.toLocaleString('en-US')} names were given after splitting, and at most ${max.toLocaleString('en-US')} are accepted per call.`,
      { requested: seen.size, max },
    );
  }

  const genes = new Map<
    string,
    { alsoSynonymOf?: readonly string[]; gene: GeneEntry; inputs: string[] }
  >();
  const candidates: GeneCandidate[] = [];
  const notFound: GeneMiss[] = [];
  let compared = 0;

  for (const input of seen) {
    const match = matchGene(snapshot, index, input);
    const [gene, ...others] = match?.matches ?? [];
    if (!match || !gene) {
      const isCompared = !ENSEMBL_LIKE.test(input.trim()) && ++compared <= MAX_COMPARED;
      notFound.push({ input, nearest: isCompared ? index.nearestSymbols(input) : [] });
    } else if (match.matches.length > MAX_MATCHES) {
      notFound.push({ input, nearest: [], sharedBy: match.matches.length });
    } else if (others.length > 0 && match.matchedBy !== 'ensembl') {
      candidates.push({ input, matchedBy: match.matchedBy, matches: match.matches });
    } else {
      const known = genes.get(gene.ensemblId) ?? { gene, inputs: [] };
      known.inputs.push(input);
      if (match.matchedBy === 'symbol') {
        const others = index.synonyms.get(fold(gene.symbol)).filter((other) => other !== gene);
        if (others.length > 0) known.alsoSynonymOf = others.map(({ symbol }) => symbol);
      }
      genes.set(gene.ensemblId, known);
    }
  }
  return { genes: [...genes.values()] satisfies ResolvedGene[], candidates, notFound };
}

interface GeneMatch {
  readonly matchedBy: GeneCandidate['matchedBy'] | 'ensembl';
  readonly matches: readonly GeneEntry[];
}

const ENSEMBL_ID = /^(ENSG\d{11})(?:\.\d+)?$/;
/** A gene without a name has its ID as its symbol, and one ID isn't close to another. */
const ENSEMBL_LIKE = /^ENS[GPT]\d/i;
const ISOFORM = /-\d+$/;

/**
 * A name without what typing and pasting change: letter case, quotes around it, and
 * the kind of dash, space, or apostrophe. `P gp` and the `P‑gp` of a PDF are P-gp.
 * PGP is not: it is another gene.
 */
const spellingOf = (name: string): string =>
  name
    .replace(/^[\s,"“”„«»]+/g, '')
    .replace(/[\s,"“”„«»]+$/g, '')
    .toUpperCase()
    .replace(/[\p{Pd}−\s]+/gu, '-')
    .replace(/[‘’ʼ′]/g, "'");

/**
 * The first kind of name that matches wins: Ensembl ID, UniProt accession, symbol,
 * synonym, full protein name. Punctuation is ignored only after no symbol is spelled
 * that way.
 */
function matchGene(snapshot: Snapshot, index: GeneIndex, input: string): GeneMatch | undefined {
  const asked = spellingOf(input);
  const [, ensemblId] = ENSEMBL_ID.exec(asked) ?? [];
  if (ensemblId) {
    const gene = snapshot.genes.get(ensemblId);
    return gene && { matchedBy: 'ensembl', matches: [gene] };
  }

  const key = fold(input);
  if (key === '') return;
  const accession = index.accessions.get(asked.replace(ISOFORM, ''));
  if (accession.length > 0) return { matchedBy: 'uniprot', matches: accession };

  const spelled = (name: string) => spellingOf(name) === asked;
  const symbols = index.symbols.get(key);
  const synonyms = index.synonyms.get(key);
  const spelledSymbols = symbols.filter(({ symbol }) => spelled(symbol));
  if (spelledSymbols.length > 0) return { matchedBy: 'symbol', matches: spelledSymbols };
  const spelledSynonyms = synonyms.filter((gene) => gene.synonyms.some(spelled));

  if (spelledSynonyms.length > 0 && symbols.length > 0) {
    // IL-25 is a synonym of two genes, one of them IL25 itself: that one is meant.
    const both = spelledSynonyms.filter((gene) => symbols.includes(gene));
    if (both.length > 0) return { matchedBy: 'symbol', matches: both };
    // P-gp is a synonym of ABCB1, and the symbol PGP is another gene. Either can be meant.
    return { matchedBy: 'synonym', matches: [...spelledSynonyms, ...symbols] };
  }
  if (spelledSynonyms.length > 0) return { matchedBy: 'synonym', matches: spelledSynonyms };
  const byName = byKey(index, key) ?? byKey(index, withGreekInitials(key));
  if (byName) return byName;
  const described = index.descriptions.get(key);
  return described.length > 0 ? { matchedBy: 'description', matches: described } : undefined;
}

function byKey(index: GeneIndex, key: string): GeneMatch | undefined {
  const symbols = index.symbols.get(key);
  if (symbols.length > 0) return { matchedBy: 'symbol', matches: symbols };
  const synonyms = index.synonyms.get(key);
  return synonyms.length > 0 ? { matchedBy: 'synonym', matches: synonyms } : undefined;
}

const GREEK_INITIALS: ReadonlyMap<string, string> = new Map([
  ['alpha', 'a'],
  ['beta', 'b'],
  ['gamma', 'g'],
  ['delta', 'd'],
  ['epsilon', 'e'],
  ['zeta', 'z'],
  ['theta', 'q'],
  ['kappa', 'k'],
  ['lambda', 'l'],
]);
const GREEK_NAME = new RegExp([...GREEK_INITIALS.keys()].join('|'), 'g');

/** Gene symbols write a Greek letter as a Latin one: IFN-γ is IFNG, TGF-β1 is TGFB1. */
const withGreekInitials = (key: string): string =>
  key.replace(GREEK_NAME, (name) => GREEK_INITIALS.get(name) ?? name);

/**
 * The resolution once HPA has said which genes it no longer holds: those move to
 * the names that weren't found.
 *
 * @param dropped Ensembl IDs.
 */
export function dropGenes(
  { candidates, genes, notFound }: GeneResolution,
  dropped: ReadonlySet<string>,
): GeneResolution {
  const isHeld = ({ gene }: ResolvedGene) => !dropped.has(gene.ensemblId);
  return {
    candidates,
    genes: genes.filter(isHeld),
    notFound: [
      ...notFound,
      ...genes
        .filter((gene) => !isHeld(gene))
        .flatMap(({ inputs }) => inputs.map((input) => ({ input, nearest: [] }))),
    ],
  };
}

/** Names quoted in a sentence. The rest are counted, and stand in the answer's own lists. */
const MAX_QUOTED = 5;

const quote = (inputs: readonly { input: string }[], words: Intl.ListFormat): string =>
  words.format(
    firstOf(
      inputs.map(({ input }) => `"${input}"`),
      MAX_QUOTED,
    ),
  );

const isCommaDescription = (index: GeneIndex, entry: string): boolean => {
  const key = fold(entry);
  if (key === '') return false;
  return index.descriptions.get(key).some((gene) => gene.description.includes(','));
};

const sortedAccessions = (uniprot: readonly string[]): string =>
  [...new Set(uniprot)].sort().join('\0');

/** True when every candidate record carries the same symbol, description, and UniProt accessions. */
export function areMatchesIndistinguishable(matches: readonly GeneEntry[]): boolean {
  const [first, ...rest] = matches;
  if (!first || rest.length === 0) return false;
  const accessions = sortedAccessions(first.uniprot);
  return rest.every(
    (other) =>
      other.symbol === first.symbol &&
      other.description === first.description &&
      sortedAccessions(other.uniprot) === accessions,
  );
}

/** A sentence for each kind of input that didn't resolve to one gene. */
export function describeUnresolved({
  candidates,
  notFound,
}: Pick<GeneResolution, 'candidates' | 'notFound'>): string[] {
  const sentences: string[] = [];
  const distinguishable: GeneCandidate[] = [];
  const indistinguishable: GeneCandidate[] = [];
  for (const candidate of candidates) {
    (areMatchesIndistinguishable(candidate.matches) ? indistinguishable : distinguishable).push(
      candidate,
    );
  }
  const [first, ...others] = distinguishable;
  if (first) {
    const names = quote(distinguishable, everyOne);
    sentences.push(
      others.length === 0
        ? `${names} names ${first.matches.length} genes; pass one of the Ensembl IDs in candidates.`
        : `${names} each name several genes; pass one of the Ensembl IDs in candidates for each.`,
    );
  }
  const [firstSame, ...otherSame] = indistinguishable;
  if (firstSame) {
    const names = quote(indistinguishable, everyOne);
    if (otherSame.length === 0) {
      const count = firstSame.matches.length;
      const ids = count === 2 ? 'both Ensembl IDs' : `all ${count} Ensembl IDs`;
      sentences.push(
        `${names} names ${count} records that HPA does not tell apart; pass ${ids} in candidates in one call.`,
      );
    } else {
      const allPairs = indistinguishable.every(({ matches }) => matches.length === 2);
      sentences.push(
        allPairs
          ? `${names} each name 2 records that HPA does not tell apart; pass both Ensembl IDs in candidates for each in one call.`
          : `${names} each name several records that HPA does not tell apart; pass all Ensembl IDs in candidates for each in one call.`,
      );
    }
  }
  const shared = notFound.filter(({ sharedBy }) => sharedBy !== undefined);
  if (shared.length > 0) sentences.push(describeShared(shared));
  const unknown = notFound.filter(({ sharedBy }) => sharedBy === undefined);
  if (unknown.length > 0) {
    const names = quote(unknown, oneOf);
    // Not that HPA lacks the gene: it has E-cadherin, as CDH1.
    sentences.push(`HPA holds protein-coding genes only and lists none under ${names}.`);
  }
  // An Ensembl ID isn't part of any name or description.
  const words = notFound.filter(({ input }) => !ENSEMBL_LIKE.test(input.trim()));
  if (words.length - shared.length > MAX_COMPARED) {
    sentences.push(`Similar symbols are looked up for the first ${MAX_COMPARED} names only.`);
  }
  if (words.length > shared.length) sentences.push('Pass the gene symbol if you know it.');
  if (words.length > 0) {
    sentences.push('To search gene names and descriptions, use hpa_search_genes with query.');
  }
  return sentences;
}

/** @param misses Names that fit too many genes, at least one. */
export function describeShared(misses: readonly GeneMiss[]): string {
  const names = quote(misses, everyOne);
  return misses.length === 1
    ? `${names} fits ${misses[0]?.sharedBy} genes, too many to list.`
    : `${names} each fit more than ${MAX_MATCHES} genes, too many to list.`;
}
