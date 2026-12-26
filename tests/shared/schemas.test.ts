/**
 * @fileoverview Tests for the inputs the tools share, as clients and people send them,
 * and for the fields that name a gene.
 * @module tests/shared/schemas.test
 */

import { z } from '@cyanheads/mcp-ts-core';
import { describe, expect, it } from 'vitest';
import { geneLabels, unresolvedTables } from '@/mcp-server/shared/gene-tables.js';
import {
  choice,
  geneIdentity,
  geneListInput,
  offByDefault,
  optionalChoice,
  optionalChoiceList,
  optionalGeneListInput,
  optionalObject,
  optionalObjectList,
  optionalQuery,
  optionalText,
  optionalTextList,
  requiredChoice,
  textInput,
  unresolvedGenes,
} from '@/mcp-server/shared/schemas.js';

const BLANKS = [undefined, '', '   ', '\n\t'];

/** Paths of the values a schema refuses. */
const refusedAt = (schema: z.ZodType, value: unknown): string[] =>
  schema.safeParse(value).error?.issues.map(({ path }) => path.join('.')) ?? [];

const accepts = (schema: z.ZodType, value: unknown): boolean => schema.safeParse(value).success;

describe('text', () => {
  it.each(BLANKS)('is unset when it is %j, and refused where it is needed', (blank) => {
    expect(optionalText('A name.').parse(blank)).toBeUndefined();
    expect(optionalQuery('A search.').parse(blank)).toBeUndefined();
    expect(accepts(textInput('A name.'), blank)).toBe(false);
  });

  it('is trimmed, and otherwise as it was typed', () => {
    const typed = 'Sjo\u0308gren\u2019s \u2013 \u201Cdry eye\u201D';
    expect(optionalText('A name.').parse(`  ${typed}\n`)).toBe(typed);
    expect(textInput('A name.').parse(`\t${typed} `)).toBe(typed);
  });

  it.each([
    ['text', optionalText('A name.'), 200],
    ['needed text', textInput('A name.'), 200],
    ['a search', optionalQuery('A search.'), 1000],
  ])('holds at most so many characters in %s', (_what, schema, most) => {
    expect(schema.parse(` ${'x'.repeat(most)} `)).toHaveLength(most);
    expect(accepts(schema, 'x'.repeat(most + 1))).toBe(false);
  });

  it('is not made of anything else', () => {
    expect(accepts(optionalText('A name.'), 7)).toBe(false);
    expect(accepts(optionalText('A name.'), ['TP53'])).toBe(false);
  });
});

describe('a list of genes', () => {
  const genes = geneListInput(3, 'Genes.');

  it.each<[what: string, sent: unknown, expected: string[]]>([
    ['a list', ['TP53', 'EGFR'], ['TP53', 'EGFR']],
    ['one name', 'TP53', ['TP53']],
    ['names with commas kept for resolver', 'TP53, EGFR,ALB', ['TP53, EGFR,ALB']],
    ['names on lines', 'TP53\r\nEGFR\n\nALB\n', ['TP53', 'EGFR', 'ALB']],
    ['names with semicolons', 'TP53; EGFR;', ['TP53', 'EGFR']],
    ['a list written as JSON', ' ["TP53", "EGFR"]', ['TP53', 'EGFR']],
    ['blanks and repeats', [' TP53 ', '', 'TP53', '  ', 'EGFR', 'EGFR'], ['TP53', 'EGFR']],
    ['a comma inside a list item', ['TP53, EGFR'], ['TP53, EGFR']],
  ])('takes %s', (_what, sent, expected) => {
    expect(genes.parse(sent)).toEqual(expected);
  });

  it('is counted after blanks and repeats are gone', () => {
    expect(genes.parse(['A', 'A', '', 'B', 'B', 'C', ' C'])).toEqual(['A', 'B', 'C']);
    expect(accepts(genes, 'A;B;C;D')).toBe(false);
  });

  it.each([undefined, '', ' , ,\n', [], ['', '  '], '[]'])('is refused when it is %j', (sent) => {
    expect(accepts(genes, sent)).toBe(false);
  });

  it.each([undefined, '', ' , ', [], [' ']])('is unset when it is optional and %j', (sent) => {
    expect(optionalGeneListInput(3, 'Genes.').parse(sent)).toBeUndefined();
  });

  it('that is optional is split and counted the same', () => {
    expect(optionalGeneListInput(2, 'Genes.').parse('TP53\nEGFR; TP53')).toEqual(['TP53', 'EGFR']);
    expect(accepts(optionalGeneListInput(2, 'Genes.'), 'A;B;C')).toBe(false);
  });

  it('names the item that is too long', () => {
    expect(refusedAt(genes, ['TP53', 'x'.repeat(201)])).toEqual(['1']);
  });

  it('splits semicolons and line breaks inside array entries, drops comma-only blanks, and splits >200-char comma lists', () => {
    expect(genes.parse(['TP53; EGFR', 'ALB\r\n'])).toEqual(['TP53', 'EGFR', 'ALB']);
    expect(genes.parse('Mucin 16, cell surface associated')).toEqual([
      'Mucin 16, cell surface associated',
    ]);
    expect(genes.parse(['Mucin 16, cell surface associated; EGFR'])).toEqual([
      'Mucin 16, cell surface associated',
      'EGFR',
    ]);
    expect(accepts(genes, [' , '])).toBe(false);
    expect(optionalGeneListInput(3, 'Genes.').parse([' , '])).toBeUndefined();
    expect(optionalGeneListInput(3, 'Genes.').parse([' , ,\n'])).toBeUndefined();
    expect(genes.parse(['TP53', ' , '])).toEqual(['TP53']);

    const longCommaList = Array.from({ length: 30 }, (_, i) => `GENE_${i}`).join(', ');
    expect(longCommaList.length).toBeGreaterThan(200);
    expect(geneListInput(50, 'Genes.').parse(longCommaList)).toHaveLength(30);
    expect(geneListInput(50, 'Genes.').parse(['TP53', longCommaList])).toHaveLength(31);
    expect(refusedAt(geneListInput(50, 'Genes.'), ['TP53', `${'x'.repeat(201)}, EGFR`])).toEqual([
      '1',
    ]);
  });

  it('says how many it takes', () => {
    const { properties } = z.toJSONSchema(z.object({ genes }), { io: 'input' });
    expect(properties?.genes).toMatchObject({ type: 'array', minItems: 1, maxItems: 3 });
  });
});

describe('a list of names', () => {
  const names = optionalTextList(2, 'Names.');

  it('is not split, because a name can hold a comma', () => {
    expect(names.parse('Lung, bronchus')).toEqual(['Lung, bronchus']);
    expect(names.parse('["liver", "Lung, bronchus"]')).toEqual(['liver', 'Lung, bronchus']);
    expect(names.parse(['Lung, bronchus', 'a; b'])).toEqual(['Lung, bronchus', 'a; b']);
  });

  it('is unset when nothing is left of it', () => {
    for (const blank of [...BLANKS, [], ['', ' ']]) expect(names.parse(blank)).toBeUndefined();
  });

  it('holds at most so many', () => {
    expect(names.parse(['a', 'b', 'a', ''])).toEqual(['a', 'b']);
    expect(accepts(names, ['a', 'b', 'c'])).toBe(false);
  });
});

describe('a choice', () => {
  const CLASSES = ['enriched', 'group_enriched', 'not_detected'] as const;

  it.each(['group_enriched', 'Group enriched', 'GROUP-ENRICHED', ' group  enriched '])(
    'is taken as %j',
    (typed) => {
      expect(requiredChoice(CLASSES, 'A class.').parse(typed)).toBe('group_enriched');
      expect(optionalChoice(CLASSES, 'A class.').parse(typed)).toBe('group_enriched');
      expect(choice(CLASSES, 'enriched', 'A class.').parse(typed)).toBe('group_enriched');
    },
  );

  it.each(BLANKS)('is its default or unset when it is %j', (blank) => {
    expect(choice(CLASSES, 'enriched', 'A class.').parse(blank)).toBe('enriched');
    expect(optionalChoice(CLASSES, 'A class.').parse(blank)).toBeUndefined();
    expect(accepts(requiredChoice(CLASSES, 'A class.'), blank)).toBe(false);
  });

  it('is refused with the ones there are', () => {
    const { error } = optionalChoice(CLASSES, 'A class.').safeParse('enhanced');
    expect(error?.issues[0]?.message).toContain('"group_enriched"');
  });

  it('can be several, in a list or with commas', () => {
    const several = optionalChoiceList(CLASSES, 'Classes.');
    expect(several.parse(['Enriched', 'enriched', 'Not detected', ''])).toEqual([
      'enriched',
      'not_detected',
    ]);
    expect(several.parse('Group enriched, not-detected')).toEqual([
      'group_enriched',
      'not_detected',
    ]);
    for (const blank of [...BLANKS, [], [''], ',']) expect(several.parse(blank)).toBeUndefined();
    expect(refusedAt(several, ['enriched', 'enhanced'])).toEqual(['1']);
  });
});

describe('a switch', () => {
  const on = offByDefault('More of it.');

  it.each([
    [true, true],
    ['true', true],
    [' TRUE ', true],
    [false, false],
    ['False', false],
    ['', false],
    [undefined, false],
  ])('reads %j as %j', (sent, expected) => {
    expect(on.parse(sent)).toBe(expected);
  });

  it.each(['yes', 1, 'on'])('refuses %j in plain words', (sent) => {
    expect(on.safeParse(sent).error?.issues[0]?.message).toBe('Must be true or false.');
  });
});

describe('an object', () => {
  const shape = { name: optionalText('A name.'), least: z.number().optional().describe('Least.') };
  const object = optionalObject(shape, 'A filter.');

  it('is unset when it holds only blanks', () => {
    for (const blank of [...BLANKS, {}, { name: '' }, { name: '  ', least: '' }]) {
      expect(object.parse(blank)).toBeUndefined();
    }
  });

  it('is kept without its blanks', () => {
    expect(object.parse({ name: '', least: 0 })).toEqual({ least: 0 });
    expect(object.parse({ name: ' liver ' })).toEqual({ name: 'liver' });
  });

  it('has no other member', () => {
    expect(accepts(object, { name: 'liver', most: 5 })).toBe(false);
    expect(accepts(object, ['liver'])).toBe(false);
    expect(accepts(object, 'liver')).toBe(false);
  });

  it('can be one of several, without the ones that are blank', () => {
    const several = optionalObjectList(shape, 2, 'Filters.');
    expect(several.parse([{ name: 'liver' }, { name: ' ' }, {}, { least: 1 }])).toEqual([
      { name: 'liver' },
      { least: 1 },
    ]);
    expect(several.parse({ name: 'liver' })).toEqual([{ name: 'liver' }]);
    expect(several.parse('[{"name": "liver"}]')).toEqual([{ name: 'liver' }]);
    for (const blank of [...BLANKS, [], [{}], [{ name: '' }]]) {
      expect(several.parse(blank)).toBeUndefined();
    }
    expect(accepts(several, [{ least: 1 }, { least: 2 }, { least: 3 }])).toBe(false);
    expect(refusedAt(several, [{ least: 1 }, { least: 'much' }])).toEqual(['1.least']);
  });
});

const TP53 = {
  symbol: 'TP53',
  ensemblId: 'ENSG00000141510',
  description: 'Tumor protein p53',
  uniprot: ['P04637'],
  antibodies: [],
  synonyms: ['LFS1'],
};

describe('a gene of an answer', () => {
  it('has the names that led to it, when some did', () => {
    expect(geneIdentity({ gene: TP53, inputs: ['p53', 'LFS1'] })).toEqual({
      symbol: 'TP53',
      ensembl_id: 'ENSG00000141510',
      uniprot: ['P04637'],
      description: 'Tumor protein p53',
      inputs: ['p53', 'LFS1'],
    });
    expect(geneIdentity({ gene: { ...TP53, uniprot: [] }, inputs: [] })).toEqual({
      symbol: 'TP53',
      ensembl_id: 'ENSG00000141510',
      uniprot: [],
      description: 'Tumor protein p53',
    });
  });

  it('is labelled by its symbol, and by its ID too when two share one', () => {
    const genes = [
      { symbol: 'TP53', ensembl_id: 'ENSG00000141510' },
      { symbol: 'POLR2J3', ensembl_id: 'ENSG00000168255' },
      { symbol: 'POLR2J3', ensembl_id: 'ENSG00000285437' },
    ];
    expect(genes.map(geneLabels(genes))).toEqual([
      'TP53',
      'POLR2J3 (ENSG00000168255)',
      'POLR2J3 (ENSG00000285437)',
    ]);
  });
});

describe('names that led to no single gene', () => {
  const unresolved = unresolvedGenes({
    candidates: [
      {
        input: 'a|b',
        matchedBy: 'synonym',
        matches: [TP53, { ...TP53, symbol: 'TP63', ensemblId: 'ENSG00000073282' }],
      },
    ],
    notFound: [
      { input: '*TP5*', nearest: ['TP53', 'TP63'] },
      { input: 'zzz', nearest: [] },
    ],
  });

  it('are given with what they fit and what is near', () => {
    expect(unresolved).toEqual({
      candidates: [
        {
          input: 'a|b',
          matched_by: 'synonym',
          matches: [
            {
              symbol: 'TP53',
              ensembl_id: 'ENSG00000141510',
              uniprot: ['P04637'],
              description: 'Tumor protein p53',
            },
            {
              symbol: 'TP63',
              ensembl_id: 'ENSG00000073282',
              uniprot: ['P04637'],
              description: 'Tumor protein p53',
            },
          ],
        },
      ],
      not_found: [
        { input: '*TP5*', nearest: ['TP53', 'TP63'] },
        { input: 'zzz', nearest: [] },
      ],
    });
  });

  it('are tables in the text, one row for each gene and name', () => {
    expect(unresolvedTables(unresolved)).toBe(
      [
        '## Names that fit several genes',
        '',
        '| Requested name | Matched by | Symbol | Ensembl ID | UniProt | Description |',
        '| :-- | :-- | :-- | :-- | :-- | :-- |',
        '| a\\|b | synonym | TP53 | ENSG00000141510 | P04637 | Tumor protein p53 |',
        '| a\\|b | synonym | TP63 | ENSG00000073282 | P04637 | Tumor protein p53 |',
        '',
        '## Names without a gene',
        '',
        '| Requested name | Similar symbols |',
        '| :-- | :-- |',
        '| \\*TP5\\* | TP53; TP63 |',
        '| zzz |  |',
      ].join('\n'),
    );
  });

  it('are nothing in the text when there are none', () => {
    expect(unresolvedTables({ candidates: [], not_found: [] })).toBe('');
  });

  it('include UniProt accessions on candidates and omit the UniProt column when every match has none', () => {
    const withUniprot = unresolvedGenes({
      candidates: [
        {
          input: 'MATR3',
          matchedBy: 'symbol',
          matches: [
            {
              ...TP53,
              symbol: 'MATR3',
              ensemblId: 'ENSG00000015479',
              uniprot: ['P43243'],
              description: 'Matrin 3',
            },
            {
              ...TP53,
              symbol: 'MATR3',
              ensemblId: 'ENSG00000280987',
              uniprot: [],
              description: 'Matrin 3',
            },
          ],
        },
      ],
      notFound: [],
    });
    expect(withUniprot.candidates[0]?.matches).toEqual([
      {
        symbol: 'MATR3',
        ensembl_id: 'ENSG00000015479',
        uniprot: ['P43243'],
        description: 'Matrin 3',
      },
      {
        symbol: 'MATR3',
        ensembl_id: 'ENSG00000280987',
        uniprot: [],
        description: 'Matrin 3',
      },
    ]);
    expect(unresolvedTables(withUniprot)).toBe(
      [
        '## Names that fit several genes',
        '',
        '| Requested name | Matched by | Symbol | Ensembl ID | UniProt | Description |',
        '| :-- | :-- | :-- | :-- | :-- | :-- |',
        '| MATR3 | symbol | MATR3 | ENSG00000015479 | P43243 | Matrin 3 |',
        '| MATR3 | symbol | MATR3 | ENSG00000280987 |  | Matrin 3 |',
      ].join('\n'),
    );

    const withoutUniprot = unresolvedGenes({
      candidates: [
        {
          input: 'POLR2J3',
          matchedBy: 'symbol',
          matches: [
            {
              ...TP53,
              symbol: 'POLR2J3',
              ensemblId: 'ENSG00000168255',
              uniprot: [],
              description: 'RNA polymerase II subunit J3',
            },
            {
              ...TP53,
              symbol: 'POLR2J3',
              ensemblId: 'ENSG00000285437',
              uniprot: [],
              description: 'RNA polymerase II subunit J3',
            },
          ],
        },
      ],
      notFound: [],
    });
    expect(unresolvedTables(withoutUniprot)).toBe(
      [
        '## Names that fit several genes',
        '',
        '| Requested name | Matched by | Symbol | Ensembl ID | Description |',
        '| :-- | :-- | :-- | :-- | :-- |',
        '| POLR2J3 | symbol | POLR2J3 | ENSG00000168255 | RNA polymerase II subunit J3 |',
        '| POLR2J3 | symbol | POLR2J3 | ENSG00000285437 | RNA polymerase II subunit J3 |',
      ].join('\n'),
    );
  });
});
