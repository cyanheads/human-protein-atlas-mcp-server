/**
 * @fileoverview Tests for finding genes by every kind of name, on all genes of the
 * bundled snapshot. The IDs were read off HPA's own table of release 26.0.
 * @module tests/services/vocabulary/gene-resolver.test
 */

import { describe, expect, it } from 'vitest';
import { otherTargets } from '@/services/vocabulary/antibody-targets.js';
import {
  describeUnresolved,
  dropGenes,
  resolveGenes,
} from '@/services/vocabulary/gene-resolver.js';
import { requireGene } from '@/services/vocabulary/one-gene.js';
import type { GeneEntry } from '@/services/vocabulary/types.js';
import { BUNDLED_SNAPSHOT as snapshot } from '../../helpers/bundled-snapshot.js';

/** `SYMBOL ENSEMBL_ID` for one gene. */
const nameOf = ({ symbol, ensemblId }: GeneEntry) => `${symbol} ${ensemblId}`;

/** What a list of names leads to, each gene in one line. */
function resolve(...inputs: string[]) {
  const { candidates, genes, notFound } = resolveGenes(snapshot, inputs);
  return {
    genes: genes.map(({ gene, inputs: from }) => [nameOf(gene), ...from]),
    candidates: candidates.map(({ input, matchedBy, matches }) => ({
      input,
      matchedBy,
      matches: matches.map(nameOf).sort(),
    })),
    notFound,
  };
}

/** The outcome of an input that means one gene. */
const only = (gene: string, input: string) => ({
  genes: [[gene, input]],
  candidates: [],
  notFound: [],
});

/** The outcome of an input that means several. */
const several = (input: string, matchedBy: string, ...matches: string[]) => ({
  genes: [],
  candidates: [{ input, matchedBy, matches }],
  notFound: [],
});

const ABCB1 = 'ABCB1 ENSG00000085563';
const ALB = 'ALB ENSG00000163631';
const CD274 = 'CD274 ENSG00000120217';
const PGP = 'PGP ENSG00000184207';
const TP53 = 'TP53 ENSG00000141510';

describe('an input that means one gene', () => {
  it.each([
    ['a symbol in any letter case', 'cyp3a4', 'CYP3A4 ENSG00000160868'],
    ['a symbol with spaces around it', '  CYP3A4\t', 'CYP3A4 ENSG00000160868'],
    ['an Ensembl ID', 'ENSG00000163631', ALB],
    ['an Ensembl ID with a version', 'ENSG00000163631.18', ALB],
    ['an Ensembl ID in lower case', ' ensg00000163631.18 ', ALB],
    ['a UniProt accession', 'P04637', TP53],
    ['a UniProt accession of an isoform', 'P04637-2', TP53],
    ['a UniProt accession in lower case', 'p04637', TP53],
    ["one of a gene's several accessions", 'Q5JWF2', 'GNAS ENSG00000087460'],
    ['a synonym', 'p53', TP53],
    ['a synonym spelled with a dash', 'PD-L1', CD274],
    ['a synonym with a dash in another place', 'PDL-1', CD274],
    ['a symbol without its dash', 'HLAA', 'HLA-A ENSG00000206503'],
    ['a symbol with a space for its dash', 'HLA A', 'HLA-A ENSG00000206503'],
    ['a symbol with a space put in', 'BRCA 1', 'BRCA1 ENSG00000012048'],
    // FBF1 has the synonym ALB.
    ["a symbol that is also another gene's synonym", 'ALB', ALB],
    // MYDGF and IL25 have the synonym IL-25, and IL25 is one of them.
    ['a synonym that is the symbol of a gene it names', 'IL-25', 'IL25 ENSG00000166090'],
    ['a Greek letter, for its Latin initial', 'IFN-\u03b3', 'IFNG ENSG00000111537'],
    ['a Greek letter spelled out', 'IFN-gamma', 'IFNG ENSG00000111537'],
    ['a Greek letter before a number', 'TGF-\u03b21', 'TGFB1 ENSG00000105329'],
    [
      'a Greek letter, for a synonym that spells it out',
      '\u03b2-catenin',
      'CTNNB1 ENSG00000168036',
    ],
    ["a protein's full name", 'insulin', 'INS ENSG00000254647'],
    ["a protein's full name in other letter case", 'TUMOR PROTEIN P53', TP53],
    ['a gene with nothing but a symbol', 'OR4F5', 'OR4F5 ENSG00000186092'],
  ])('can be %s: %j', (_, input, gene) => {
    expect(resolve(input)).toEqual(only(gene, input));
  });

  it.each([
    ['a non-breaking hyphen', 'PD\u2011L1', CD274],
    ['an en dash', 'PD\u2013L1', CD274],
    ['a minus sign', 'PD\u2212L1', CD274],
    ['a non-breaking space', '\u00a0TP53\u00a0', TP53],
    ['curly quotes around it', '\u201cTP53\u201d', TP53],
    ['a comma left behind it', 'TP53,', TP53],
    ['a curly apostrophe', 'CK2alpha\u2019', 'CSNK2A2 ENSG00000070770'],
    ['a non-breaking hyphen before the isoform', 'P04637\u20112', TP53],
    ['an en dash before the isoform', 'P04637\u20132', TP53],
    ['an accent as one character', 'Anti-M\u00fcllerian hormone', 'AMH ENSG00000104899'],
    ['an accent as its own mark', 'Anti\u2013Mu\u0308llerian hormone', 'AMH ENSG00000104899'],
  ])('can be pasted with %s: %j', (_, input, gene) => {
    expect(resolve(input)).toEqual(only(gene, input));
  });
});

describe('an input that means several genes', () => {
  it.each([
    [
      'p21',
      'synonym',
      ['CDKN1A ENSG00000124762', 'NSG1 ENSG00000168824', 'TCEAL1 ENSG00000172465'],
    ],
    ['PSA', 'synonym', ['KLK3 ENSG00000142515', 'NPEPPS ENSG00000141279', 'PSAT1 ENSG00000135069']],
    ['ZNT8', 'synonym', ['SLC30A10 ENSG00000196660', 'SLC30A8 ENSG00000164756']],
    ['MATR3', 'symbol', ['MATR3 ENSG00000015479', 'MATR3 ENSG00000280987']],
    ['prodh', 'symbol', ['PRODH ENSG00000100033', 'PRODH ENSG00000277196']],
    ['TBCE', 'symbol', ['TBCE ENSG00000284770', 'TBCE ENSG00000285053']],
    [
      'Mitochondrial elongation factor 1',
      'description',
      ['ENSG00000285025 ENSG00000285025', 'MIEF1 ENSG00000100335'],
    ],
  ])('gives all of them for %j', (input, matchedBy, matches) => {
    expect(resolve(input)).toEqual(several(input, matchedBy, ...matches));
  });

  it('gives the 14 histone genes that share an accession', () => {
    const { candidates, genes, notFound } = resolveGenes(snapshot, ['P62805']);
    expect(genes).toEqual([]);
    expect(notFound).toEqual([]);
    expect(candidates).toHaveLength(1);
    expect(candidates[0]?.matchedBy).toBe('uniprot');
    expect(candidates[0]?.matches.map(({ symbol }) => symbol).sort()).toEqual(
      [1, 11, 12, 13, 14, 15, 16, 2, 3, 4, 5, 6, 8, 9].map((number) => `H4C${number}`),
    );
  });

  it.each([
    ['as HPA spells it', 'P-gp'],
    ['in capitals', 'P-GP'],
    ['with a non-breaking hyphen', 'P\u2011gp'],
    ['with an en dash', 'P\u2013gp'],
    ['with a minus sign', 'P\u2212gp'],
    ['with a space', 'P gp'],
    ['with a non-breaking space', 'P\u00a0gp'],
    ['in curly quotes', '\u201cP-gp\u201d'],
  ])("doesn't pick the gene PGP for P-gp, a synonym of ABCB1, %s", (_, input) => {
    expect(resolve(input)).toEqual(several(input, 'synonym', ABCB1, PGP));
  });

  it('is told from the symbol PGP, which means that gene', () => {
    expect(resolve('PGP')).toEqual(only(PGP, 'PGP'));
    expect(resolve('pgp')).toEqual(only(PGP, 'pgp'));
  });
});

describe('an input HPA has no gene for', () => {
  it.each([
    // Its closest symbols are two edits away, which is too far for four letters.
    ['XIST', []],
    ['EGFRR', ['EGFR', 'EGF', 'EGFL6']],
    ['cyp3a44', ['CYP3A4', 'CYP3A43', 'CYP3A5']],
    ['INSX', ['INS', 'INSC', 'INSR']],
    // CD33 and CD34 are as close, and have another number.
    ['CD3', ['CD3D', 'CD3E', 'CD3G']],
    ['QQ', []],
    ['ZZZZZZZZ', []],
  ])('%j comes with the closest symbols %j', (input, nearest) => {
    expect(resolve(input)).toEqual({ genes: [], candidates: [], notFound: [{ input, nearest }] });
  });

  it.each([
    'ENSG00000229807',
    'ensg00000229807.13',
    'ENSG0000016363',
    'ENST00000269305',
    'ENSP00000269305.4',
  ])('%j, an Ensembl ID, is not compared with symbols', (input) => {
    expect(resolve(input).notFound).toEqual([{ input, nearest: [] }]);
  });

  it('can be a description that more than 20 genes share', () => {
    // HPA describes 267 genes so, two of them with a second space.
    expect(resolve('novel protein')).toEqual({
      genes: [],
      candidates: [],
      notFound: [{ input: 'novel protein', nearest: [], sharedBy: 267 }],
    });
  });

  it('comes with close symbols for the first 100 names', () => {
    const asked = Array.from(
      { length: 101 },
      (_, index) => `EGFR${'ABCDEFGHIJK'[Math.floor(index / 10)]}${index % 10}`,
    );
    const { notFound } = resolveGenes(snapshot, ['ENSG00000229807', ...asked]);
    const compared = notFound.filter(({ nearest }) => nearest.length > 0);
    expect(compared.map(({ input }) => input)).toEqual(asked.slice(0, 100));
  });

  it.each(['', '   ', '\u2014', '\u201c\u201d'])('can be blank: %j', (input) => {
    expect(resolve(input)).toEqual({
      genes: [],
      candidates: [],
      notFound: [{ input, nearest: [] }],
    });
  });
});

describe('a list', () => {
  it('gives one entry per gene, with every input that led to it, in the order named', () => {
    expect(
      resolve('p53', 'ALB', 'P04637', 'ENSG00000141510.20', 'TP53', 'albumin', 'EGFR').genes,
    ).toEqual([
      [TP53, 'p53', 'P04637', 'ENSG00000141510.20', 'TP53'],
      [ALB, 'ALB', 'albumin'],
      ['EGFR ENSG00000146648', 'EGFR'],
    ]);
  });

  it('counts the same input once', () => {
    expect(resolve('ALB', 'ALB', 'XIST', 'XIST', 'p21', 'p21')).toMatchObject({
      genes: [[ALB, 'ALB']],
      candidates: [{ input: 'p21' }],
      notFound: [{ input: 'XIST' }],
    });
  });

  it('keeps the genes that resolve beside a candidate and a miss', () => {
    const { candidates, genes, notFound } = resolve('XIST', 'EGFR', 'p21', 'alb');
    expect(genes).toEqual([
      ['EGFR ENSG00000146648', 'EGFR'],
      [ALB, 'alb'],
    ]);
    expect(candidates.map(({ input }) => input)).toEqual(['p21']);
    expect(notFound.map(({ input }) => input)).toEqual(['XIST']);
  });

  it('can resolve to nothing', () => {
    expect(resolve('XIST', 'MALAT1')).toMatchObject({ genes: [], candidates: [] });
    expect(resolve()).toEqual({ genes: [], candidates: [], notFound: [] });
  });

  it('gives what the source has for a gene', () => {
    const [found] = resolveGenes(snapshot, ['ZnT-8']).genes;
    expect(found).toEqual({
      inputs: ['ZnT-8'],
      gene: {
        ensemblId: 'ENSG00000164756',
        symbol: 'SLC30A8',
        synonyms: ['ZnT-8', 'ZNT8'],
        uniprot: ['Q8IWU4'],
        description: 'Solute carrier family 30 member 8',
        antibodies: ['HPA065953', 'HPA076165'],
      },
    });
  });

  it('says which other genes have a symbol as a synonym', () => {
    const othersOf = (...inputs: string[]) =>
      resolveGenes(snapshot, inputs).genes.map(({ alsoSynonymOf, gene }) => [
        gene.symbol,
        alsoSynonymOf,
      ]);
    // TTF-1, the lung marker, is NKX2-1.
    expect(othersOf('TTF1')).toEqual([['TTF1', ['NKX2-1']]]);
    expect(othersOf('ar', 'ALB')).toEqual([
      ['AR', ['AKR1B1', 'AREG']],
      ['ALB', ['FBF1']],
    ]);
    // An ID or a synonym says which gene is meant, and EGFR is nobody else's name.
    expect(othersOf('ENSG00000125482', 'P10275', 'albumin', 'EGFR')).toEqual([
      ['TTF1', undefined],
      ['AR', undefined],
      ['ALB', undefined],
      ['EGFR', undefined],
    ]);
    expect(othersOf('ENSG00000125482', 'TTF1')).toEqual([['TTF1', ['NKX2-1']]]);
  });
});

describe('genes HPA no longer holds', () => {
  it('move to the names that were not found, one line for each input', () => {
    const resolution = resolveGenes(snapshot, ['TP53', 'p53', 'ALB', 'XIST', 'p21']);
    const { candidates, genes, notFound } = dropGenes(resolution, new Set(['ENSG00000141510']));
    expect(genes.map(({ gene }) => gene.symbol)).toEqual(['ALB']);
    expect(notFound).toEqual([
      { input: 'XIST', nearest: [] },
      { input: 'TP53', nearest: [] },
      { input: 'p53', nearest: [] },
    ]);
    expect(candidates).toEqual(resolution.candidates);
  });
});

describe('the sentences about what did not resolve', () => {
  const describeInputs = (...inputs: string[]) =>
    describeUnresolved(resolveGenes(snapshot, inputs));

  const NONE_UNDER = 'HPA holds protein-coding genes only and lists none under';
  const SYMBOL = 'Pass the gene symbol if you know it.';
  const SEARCH = 'To search gene names and descriptions, use hpa_search_genes with query.';

  it('are none when everything did', () => {
    expect(describeInputs('ALB', 'TP53')).toEqual([]);
  });

  it('count the genes of one name', () => {
    expect(describeInputs('p21', 'ALB')).toEqual([
      '"p21" names 3 genes; pass one of the Ensembl IDs in candidates.',
    ]);
  });

  it('name several names together', () => {
    expect(describeInputs('p21', 'PSA', 'MATR3')).toEqual([
      '"p21", "PSA", and "MATR3" each name several genes; pass one of the Ensembl IDs in candidates for each.',
    ]);
  });

  it('point to the symbol, then to the search by words, for a name without a gene', () => {
    // HPA has the gene, as CDH1.
    expect(describeInputs('E-cadherin')).toEqual([`${NONE_UNDER} "E-cadherin".`, SYMBOL, SEARCH]);
  });

  it('leave both out when every miss is an Ensembl ID', () => {
    expect(describeInputs('ENSG00000229807', 'ENST00000269305')).toEqual([
      `${NONE_UNDER} "ENSG00000229807" or "ENST00000269305".`,
    ]);
    expect(describeInputs('ENSG00000229807', 'XIST')).toEqual([
      `${NONE_UNDER} "ENSG00000229807" or "XIST".`,
      SYMBOL,
      SEARCH,
    ]);
  });

  it('quote five names and count the rest', () => {
    const missing = Array.from({ length: 1_006 }, (_, index) => `NOGENE${index}`);
    expect(describeInputs(...missing)[0]).toBe(
      `${NONE_UNDER} "NOGENE0", "NOGENE1", "NOGENE2", "NOGENE3", "NOGENE4", or 1,001 more.`,
    );
  });

  it('say that a name fits too many genes to list them', () => {
    expect(describeInputs('novel protein')).toEqual([
      '"novel protein" fits 267 genes, too many to list.',
      SEARCH,
    ]);
    expect(describeInputs('novel protein', 'XIST', 'Novel Protein')).toEqual([
      '"novel protein" and "Novel Protein" each fit more than 20 genes, too many to list.',
      `${NONE_UNDER} "XIST".`,
      SYMBOL,
      SEARCH,
    ]);
  });

  it('say when only the first 100 names were compared with symbols', () => {
    const missing = Array.from({ length: 101 }, (_, index) => `NOGENE${index}`);
    const limit = 'Similar symbols are looked up for the first 100 names only.';
    expect(describeInputs(...missing)).toContain(limit);
    expect(describeInputs(...missing.slice(1))).not.toContain(limit);
  });

  it('come for both kinds, the candidates first', () => {
    expect(describeInputs('XIST', 'p21')).toEqual([
      '"p21" names 3 genes; pass one of the Ensembl IDs in candidates.',
      `${NONE_UNDER} "XIST".`,
      SYMBOL,
      SEARCH,
    ]);
  });
});

describe('the one gene a tool needs', () => {
  it('comes with the input that led to it', () => {
    expect(requireGene(snapshot, ' alb ')).toMatchObject({
      gene: { ensemblId: 'ENSG00000163631' },
      inputs: [' alb '],
    });
  });

  it('is an error with every match when the name fits several', () => {
    expect(() => requireGene(snapshot, 'TBCE')).toThrow(
      expect.objectContaining({
        message: '"TBCE" names 2 genes: TBCE (ENSG00000284770), TBCE (ENSG00000285053).',
        data: {
          reason: 'gene_ambiguous',
          input: 'TBCE',
          matched_by: 'symbol',
          matches: [
            {
              symbol: 'TBCE',
              ensembl_id: 'ENSG00000284770',
              description: 'Tubulin folding cofactor E',
            },
            {
              symbol: 'TBCE',
              ensembl_id: 'ENSG00000285053',
              description: 'Tubulin folding cofactor E',
            },
          ],
        },
      }),
    );
  });

  it('is an error when the name fits too many genes to list them', () => {
    expect(catchError(() => requireGene(snapshot, 'novel protein'))).toMatchObject({
      message: '"novel protein" fits 267 genes, too many to list.',
      data: { reason: 'gene_not_found', input: 'novel protein', nearest: [] },
    });
  });

  it('is an error with the closest symbols when nothing fits', () => {
    expect(() => requireGene(snapshot, 'EGFRR')).toThrow(
      expect.objectContaining({
        message:
          'The Human Protein Atlas lists no gene under "EGFRR". Did you mean EGFR, EGF, or EGFL6?',
        data: { reason: 'gene_not_found', input: 'EGFRR', nearest: ['EGFR', 'EGF', 'EGFL6'] },
      }),
    );
    expect(() => requireGene(snapshot, 'XIST')).toThrow(
      expect.objectContaining({
        message: 'The Human Protein Atlas lists no gene under "XIST".',
        data: { reason: 'gene_not_found', input: 'XIST', nearest: [] },
      }),
    );
  });
});

describe('the other genes an antibody detects', () => {
  it('are named by symbol, sorted, without the gene asked about', () => {
    expect(otherTargets(snapshot, 'HPA038922', { ensemblId: 'ENSG00000000971' })).toEqual([
      'CFHR1',
    ]);
    expect(otherTargets(snapshot, 'HPA038922', { ensemblId: 'ENSG00000244414' })).toEqual(['CFH']);
  });

  it('are named by Ensembl ID where two genes share the symbol', () => {
    expect(otherTargets(snapshot, 'HPA046970', { ensemblId: 'ENSG00000005075' })).toEqual([
      'ENSG00000168255',
      'ENSG00000270249',
      'ENSG00000285437',
      'POLR2J2',
    ]);
  });

  it('are none for an antibody of one gene, and for one HPA does not have', () => {
    expect(otherTargets(snapshot, 'HPA076165', { ensemblId: 'ENSG00000164756' })).toEqual([]);
    expect(otherTargets(snapshot, 'HPA999999', { ensemblId: 'ENSG00000164756' })).toEqual([]);
  });
});

/** The error a function throws, with what it carries. */
function catchError(run: () => unknown): Error & { data?: Record<string, unknown> } {
  try {
    run();
  } catch (error) {
    return error as Error & { data?: Record<string, unknown> };
  }
  throw new Error('An error was expected.');
}
