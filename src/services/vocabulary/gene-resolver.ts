/**
 * @fileoverview Symbols, synonyms, protein names, Ensembl IDs, and UniProt
 * accessions to genes.
 * @module services/vocabulary/gene-resolver
 */

import { everyOne, oneOf } from '@/utils/word-lists.js';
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

/**
 * Finds the genes a list of names means. A name that fits several genes is a
 * candidate: none is chosen.
 */
export function resolveGenes(snapshot: Snapshot, inputs: readonly string[]): GeneResolution {
  const index = geneIndexOf(snapshot);
  const genes = new Map<string, { gene: GeneEntry; inputs: string[] }>();
  const candidates: GeneCandidate[] = [];
  const notFound: GeneMiss[] = [];

  for (const input of new Set(inputs)) {
    const match = matchGene(snapshot, index, input);
    const [gene, ...others] = match?.matches ?? [];
    if (!match || !gene) {
      const nearest = ENSEMBL_LIKE.test(input.trim()) ? [] : index.nearestSymbols(input);
      notFound.push({ input, nearest });
    } else if (others.length > 0 && match.matchedBy !== 'ensembl') {
      candidates.push({ input, matchedBy: match.matchedBy, matches: match.matches });
    } else {
      const known = genes.get(gene.ensemblId);
      if (known) known.inputs.push(input);
      else genes.set(gene.ensemblId, { gene, inputs: [input] });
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
    .replace(/^[\s"“”„«»]+|[\s"“”„«»]+$/g, '')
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

function quote(inputs: readonly string[], words: Intl.ListFormat): string {
  const names = inputs.slice(0, MAX_QUOTED).map((input) => `"${input}"`);
  const more = inputs.length - names.length;
  if (more > 0) names.push(`${more.toLocaleString('en-US')} more`);
  return words.format(names);
}

/** A sentence for each kind of input that didn't resolve to one gene. */
export function describeUnresolved({
  candidates,
  notFound,
}: Pick<GeneResolution, 'candidates' | 'notFound'>): string[] {
  const sentences: string[] = [];
  const [first, ...others] = candidates;
  if (first) {
    const names = quote(
      candidates.map(({ input }) => input),
      everyOne,
    );
    sentences.push(
      others.length === 0
        ? `${names} names ${first.matches.length} genes; pass one of the Ensembl IDs in candidates.`
        : `${names} each name several genes; pass one of the Ensembl IDs in candidates for each.`,
    );
  }
  if (notFound.length > 0) {
    const names = quote(
      notFound.map(({ input }) => input),
      oneOf,
    );
    sentences.push(`HPA holds protein-coding genes only and has no record of ${names}.`);
    // An Ensembl ID isn't part of any name or description.
    if (notFound.some(({ input }) => !ENSEMBL_LIKE.test(input.trim()))) {
      sentences.push('To search gene names and descriptions, use hpa_search_genes with query.');
    }
  }
  return sentences;
}
