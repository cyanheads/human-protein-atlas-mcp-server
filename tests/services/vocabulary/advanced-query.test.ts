/**
 * @fileoverview Tests for reading a search the caller wrote in HPA's own syntax,
 * against all fields of the bundled snapshot.
 * @module tests/services/vocabulary/advanced-query.test
 */

import { describe, expect, it } from 'vitest';
import { parseAdvancedQuery } from '@/services/vocabulary/advanced-query.js';
import { BUNDLED_SNAPSHOT as snapshot } from '../../helpers/bundled-snapshot.js';

const textsOf = (query: string) =>
  parseAdvancedQuery(snapshot, query).clauses.map(({ text }) => text);

const refusal = (message: string, data: object = {}) =>
  expect.objectContaining({
    message: expect.stringContaining(message),
    data: expect.objectContaining({ reason: 'bad_query', ...data }),
  });

describe('one field', () => {
  it('becomes a clause that says where it came from', () => {
    expect(parseAdvancedQuery(snapshot, 'chromosome:7')).toEqual({
      clauses: [
        {
          filter: 'advanced_query',
          text: 'chromosome:7',
          applied: 'advanced_query "chromosome:7"',
        },
      ],
      unchecked: [],
    });
  });

  it.each([
    ['several values', 'chromosome:7,8,X', 'chromosome:7,8,X'],
    [
      'several parts',
      'tissue_category_rna:Liver;Tissue enriched',
      'tissue_category_rna:Liver;Tissue enriched',
    ],
    [
      'several values in each part',
      'tissue_category_rna:Liver,Kidney;Tissue enriched,Group enriched',
      'tissue_category_rna:Liver,Kidney;Tissue enriched,Group enriched',
    ],
    ['spaces around everything', ' chromosome : 7 , 8 ', 'chromosome:7,8'],
    [
      'other letter case, a plural, and a hyphen',
      'Tissue_Category_RNA:livers;tissue-enriched',
      'tissue_category_rna:Liver;Tissue enriched',
    ],
    ['curly quotes', 'protein_class:\u201cEnzymes\u201d', 'protein_class:Enzymes'],
    ['a value that starts like a shorter one', 'chromosome:17,1', 'chromosome:17,1'],
  ])('can have %s', (_, query, text) => {
    expect(textsOf(query)).toEqual([text]);
  });

  it('can leave out a part that is not the last, as the form of HPA does', () => {
    expect(textsOf('prognostic:Unfavorable - validated prognostic')).toEqual([
      'prognostic:Unfavorable - validated prognostic',
    ]);
    expect(textsOf('tissue_category_rna:group enriched')).toEqual([
      'tissue_category_rna:Group enriched',
    ]);
  });
});

describe('a value that holds a separator', () => {
  it.each([
    // A colon.
    'expressionclustertissue:14:Adipose tissue - Angiogenesis',
    // A semicolon, once and twice.
    'metabolic_subsystem:Alanine; aspartate and glutamate metabolism',
    'metabolic_subsystem:Valine; leucine; and isoleucine metabolism',
    // Both.
    'expressionclustercellline:35:RS4;11 - Unknown function',
    // A comma, in a second part.
    'species_tissue_category_rna:Blood, PBMC',
    // A greater-than sign, beside the same number without one.
    'nr_transcripts:>10',
    'nr_transcripts:10',
  ])('is taken whole: %s', (query) => {
    expect(textsOf(query)).toEqual([query]);
  });

  it('can stand beside others', () => {
    expect(
      textsOf(
        'metabolic_subsystem:alanine; aspartate and glutamate metabolism,Valine; leucine; and isoleucine metabolism AND chromosome:7',
      ),
    ).toEqual([
      'metabolic_subsystem:Alanine; aspartate and glutamate metabolism,Valine; leucine; and isoleucine metabolism',
      'chromosome:7',
    ]);
  });

  it('is taken before a shorter value it starts with', () => {
    const field = {
      name: 'sample',
      slots: [{ label: 'Sample', multiple: true, values: ['Blood', 'Blood, PBMC', 'PBMC'] }],
    };
    const read = (query: string) =>
      parseAdvancedQuery({ ...snapshot, fields: new Map([['sample', field]]) }, query).clauses[0]
        ?.applied;
    expect(read('sample:blood, pbmc')).toBe('advanced_query "sample:Blood, PBMC"');
    expect(read('sample:blood,blood, pbmc')).toBe('advanced_query "sample:Blood,Blood, PBMC"');
    expect(read('sample:pbmc,blood')).toBe('advanced_query "sample:PBMC,Blood"');
  });

  it('is found with an en dash for its hyphen', () => {
    expect(textsOf('expressionclustertissue:14:Adipose tissue \u2013 Angiogenesis')).toEqual([
      'expressionclustertissue:14:Adipose tissue - Angiogenesis',
    ]);
  });
});

describe('every listed value of every field', () => {
  it('is accepted, and sent as it is listed', () => {
    const changed = Array.from(snapshot.fields.values()).flatMap(({ name, slots }) =>
      slots.flatMap(({ values = [] }) =>
        values.map((value) => `${name}:${value}`).filter((query) => textsOf(query)[0] !== query),
      ),
    );
    expect(changed).toEqual([]);
  });
});

describe('several fields', () => {
  it.each([
    ['AND', 'chromosome:7 AND protein_class:Enzymes', ['chromosome:7', 'protein_class:Enzymes']],
    [
      'NOT',
      'chromosome:7 NOT protein_class:Enzymes',
      ['chromosome:7', 'NOT protein_class:Enzymes'],
    ],
    [
      'AND NOT',
      'chromosome:7 AND NOT protein_class:Enzymes',
      ['chromosome:7', 'NOT protein_class:Enzymes'],
    ],
    [
      'line breaks',
      'chromosome:7\n  AND\n  protein_class:Enzymes',
      ['chromosome:7', 'protein_class:Enzymes'],
    ],
    [
      'three terms',
      'NOT chromosome:7 AND chromosome:8 NOT chromosome:9',
      ['NOT chromosome:7', 'chromosome:8', 'NOT chromosome:9'],
    ],
  ])('are joined by %s', (_, query, texts) => {
    expect(textsOf(query)).toEqual(texts);
  });

  it('can be one that is negated alone', () => {
    expect(parseAdvancedQuery(snapshot, 'NOT chromosome:7').clauses).toEqual([
      {
        filter: 'advanced_query',
        text: 'NOT chromosome:7',
        applied: 'advanced_query "NOT chromosome:7"',
      },
    ]);
  });

  it('are not joined by a joiner inside a value', () => {
    expect(
      textsOf('prognostic:Cervical Squamous Cell Carcinoma and Endocervical Adenocarcinoma'),
    ).toEqual(['prognostic:Cervical Squamous Cell Carcinoma and Endocervical Adenocarcinoma']);
  });

  it.each([
    ['chromosome:7 OR chromosome:8', 'joins fields with OR, which HPA has no form for'],
    ['chromosome:7 or chromosome:8', 'joins fields with "or", which HPA has no form for'],
    ['chromosome:7 and chromosome:8', 'joins fields with "and". Write it in capitals: AND.'],
    ['chromosome:7 not chromosome:8', 'joins fields with "not". Write it in capitals: NOT.'],
    ['chromosome:7 AND', 'ends with AND, and nothing follows it'],
    ['chromosome:7 AND NOT', 'ends with NOT, and nothing follows it'],
    ['NOT', 'ends with NOT, and nothing follows it'],
  ])('are refused as %j', (query, message) => {
    expect(() => textsOf(query)).toThrow(refusal(message));
  });

  it('are refused with OR, and with the way to write alternatives', () => {
    expect(() => textsOf('chromosome:7 OR protein_class:Enzymes')).toThrow(
      'For alternatives inside one field, separate its values with commas.',
    );
  });
});

describe('a field or value HPA does not list', () => {
  it('is refused with the closest fields', () => {
    expect(() => textsOf('chromosme:7')).toThrow(
      refusal('"chromosme" is not a field that advanced_query accepts. Did you mean chromosome?', {
        field: 'chromosme',
        nearest: ['chromosome'],
      }),
    );
  });

  it('is refused with the closest values, and the part it was read for', () => {
    expect(() => textsOf('tissue_category_rna:livr;Tissue enriched')).toThrow(
      refusal('"livr" is not a value of tissue_category_rna (Tissue). Did you mean Liver?', {
        field: 'tissue_category_rna',
        value: 'livr',
        nearest: ['Liver'],
      }),
    );
    expect(() => textsOf('chromosome:99')).toThrow(
      refusal('"99" is not a value of chromosome.', { value: '99' }),
    );
    expect(() => textsOf('tissue_category_rna:Liver;Enrichd')).toThrow(
      '"Enrichd" is not a value of tissue_category_rna (Category).',
    );
  });

  it('is refused with the part that has the value, and the order of the parts', () => {
    expect(() => textsOf('multiplex_tissue:Salivary gland,Testis')).toThrow(
      refusal(
        '"Testis" is not a value of multiplex_tissue (Antibody panel), but one of its part Tissue. The parts stand in the order Antibody panel; Tissue; Main location, and Any leaves one open.',
        { field: 'multiplex_tissue', value: 'Testis' },
      ),
    );
    expect(textsOf('multiplex_tissue:Any;Salivary gland,Testis')).toEqual([
      'multiplex_tissue:Any;Salivary gland,Testis',
    ]);
  });

  it('is refused with the class that pools it', () => {
    expect(() => textsOf('tissue_category_rna:cerebellum')).toThrow(
      refusal(
        '"cerebellum" is not a value of tissue_category_rna (Tissue). HPA\'s class for it is Brain.',
        { nearest: ['Brain'] },
      ),
    );
  });

  it('is refused behind values that are listed', () => {
    expect(() => textsOf('chromosome:7,8,99')).toThrow(refusal('"99" is not a value'));
    expect(() => textsOf('chromosome:7 AND chromosome:99')).toThrow(refusal('"99" is not a value'));
  });

  it.each([
    'tissue_category_ms_ptdb',
    'tissue_tau_score_ms_ptdb',
    'cancer_de_ms_ptdb',
    'cancer_category_ms_ptdb',
    'cancer_tau_score_ms_ptdb',
  ])('is refused where the field is not supported: %s', (field) => {
    expect(() => textsOf(`${field}:Liver`)).toThrow(
      refusal(`"${field}" is not a field that advanced_query accepts.`, { field }),
    );
  });

  it('is refused for the order, which has an input of its own', () => {
    expect(() => textsOf('sort_by:Gene')).toThrow(
      refusal('advanced_query cannot hold sort_by. Use the sort input for the order.', {
        field: 'sort_by',
      }),
    );
    expect(() => textsOf('chromosome:7 AND sort_by:Position')).toThrow(refusal('sort_by'));
  });

  it('is refused for words without a field, with an example', () => {
    expect(() => textsOf('TP53')).toThrow(
      refusal(
        '"TP53" in advanced_query names no field. Write field:value, such as gene_name:TP53, or pass the words as query.',
      ),
    );
    expect(() => textsOf('surface proteins')).toThrow(refusal('such as gene_name:EGFR'));
    expect(() => textsOf('   ')).toThrow(refusal('names no field'));
  });

  it('is refused for one part too many', () => {
    expect(() => textsOf('chromosome:7;8')).toThrow(
      refusal('chromosome takes one part, separated by semicolons, and "8" is one too many.', {
        field: 'chromosome',
        value: '8',
      }),
    );
    expect(() => textsOf('subcell_location:Cytosol;Main location;x')).toThrow(
      'subcell_location takes 2 parts (Location; Searches), separated by semicolons, and "x" is one too many.',
    );
    // The parts are the wrong way round.
    expect(() => textsOf('tissue_category_rna:Tissue enriched;Liver')).toThrow(
      'tissue_category_rna takes 2 parts (Tissue; Category), separated by semicolons, and "Liver" is one too many.',
    );
  });
});

describe('a value of a field that takes any text', () => {
  it('is sent as written, listed as unchecked, and named in a notice', () => {
    const { clauses, unchecked } = parseAdvancedQuery(snapshot, 'chromosome:7 AND gene_name:abC-1');
    expect(clauses.map(({ text }) => text)).toEqual(['chromosome:7', 'gene_name:abC-1']);
    expect(clauses.map(({ notice }) => notice)).toEqual([
      undefined,
      'gene_name takes any text here, so "abC-1" was not checked. HPA answers a value it doesn\'t know with no genes.',
    ]);
    expect(unchecked).toEqual([{ field: 'gene_name', value: 'abC-1' }]);
  });

  it('is only the open part of a field that lists the others', () => {
    const { clauses, unchecked } = parseAdvancedQuery(
      snapshot,
      'normal_expression:liver;hepatocytes;High',
    );
    expect(clauses[0]?.text).toBe('normal_expression:Liver;hepatocytes;High');
    expect(clauses[0]?.notice).toBe(
      'normal_expression takes any text here, so "hepatocytes" and "High" were not checked. HPA answers a value it doesn\'t know with no genes.',
    );
    expect(unchecked).toEqual([
      { field: 'normal_expression', value: 'hepatocytes' },
      { field: 'normal_expression', value: 'High' },
    ]);
  });

  it('can hold a comma, a colon, and a lower-case joiner', () => {
    expect(parseAdvancedQuery(snapshot, 'external_id:P04637,ENSG00000163631')).toMatchObject({
      clauses: [{ text: 'external_id:P04637,ENSG00000163631' }],
      unchecked: [{ field: 'external_id', value: 'P04637,ENSG00000163631' }],
    });
    expect(textsOf('all:kinase and binding: yes')).toEqual(['all:kinase and binding: yes']);
  });
});

describe('a text with half a character', () => {
  it.each(['gene_name:\uD83D', 'all:a\uDC00b AND chromosome:7'])('is refused: %j', (text) => {
    expect(() => parseAdvancedQuery(snapshot, text)).toThrow(
      refusal('advanced_query holds half of a two-part character, such as a cut emoji. Remove it.'),
    );
  });
});

describe('a blank value or part', () => {
  it.each([
    ['chromosome:7;', 'chromosome:7'],
    ['chromosome:7,', 'chromosome:7'],
    ['chromosome:,7', 'chromosome:7'],
    ['chromosome:7,,8', 'chromosome:7,8'],
    ['chromosome:7, ,8', 'chromosome:7,8'],
    ['gene_name:,TP53', 'gene_name:TP53'],
    ['gene_name:TP53;', 'gene_name:TP53'],
    [
      'prognostic:;Unfavorable - validated prognostic',
      'prognostic:Unfavorable - validated prognostic',
    ],
    ['tissue_category_rna:Liver,;Tissue enriched', 'tissue_category_rna:Liver;Tissue enriched'],
  ])('is left out: %j is %j', (query, text) => {
    expect(textsOf(query)).toEqual([text]);
  });

  it('is never named as a value that was not checked', () => {
    expect(parseAdvancedQuery(snapshot, 'normal_expression:liver;;High')).toEqual({
      clauses: [
        {
          filter: 'advanced_query',
          text: 'normal_expression:Liver;High',
          applied: 'advanced_query "normal_expression:Liver;High"',
          notice:
            'normal_expression takes any text here, so "High" was not checked. HPA answers a value it doesn\'t know with no genes.',
        },
      ],
      unchecked: [{ field: 'normal_expression', value: 'High' }],
    });
  });

  it.each(['chromosome:', 'chromosome:  ', 'chromosome:;', 'gene_name: , ;'])(
    'is refused when there is nothing else: %j',
    (query) => {
      expect(() => textsOf(query)).toThrow(refusal('in advanced_query has no value.'));
    },
  );
});
