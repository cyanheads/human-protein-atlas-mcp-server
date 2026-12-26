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
  const FIELDS_REQUIRING_LATER_SLOT = new Set([
    'uniprot_keyword',
    'normal_expression',
    'st_niche_category',
    'conservation_category',
    'conservation_overlap',
  ]);

  it('is accepted, and sent as it is listed', () => {
    const changed: string[] = [];
    for (const { name, slots } of snapshot.fields.values()) {
      if (FIELDS_REQUIRING_LATER_SLOT.has(name)) continue;
      for (const [slotIndex, { values = [] }] of slots.entries()) {
        for (const value of values) {
          const query =
            name === 'ce_enriched' && slotIndex === 2
              ? `${name}:Liver;Any;${value}`
              : `${name}:${value}`;
          if (textsOf(query)[0] !== query) changed.push(query);
        }
      }
    }
    expect(changed).toEqual([]);
  });

  it('accepts every dependent value under its parent and sends it as listed', () => {
    const changed: string[] = [];
    for (const { name, slots } of snapshot.fields.values()) {
      for (const [slotIndex, slot] of slots.entries()) {
        if (!slot.dependent) continue;
        for (const [parent, list] of slot.dependent.byParent) {
          for (const value of list) {
            let query: string;
            if (name === 'normal_expression' && slotIndex === 1) {
              if (parent === 'Any' && value === 'Any') continue;
              const level = slots[2]?.dependent?.byParent.get(value)?.[0] ?? 'High';
              query = `${name}:${parent};${value};${level}`;
            } else if (name === 'normal_expression' && slotIndex === 2) {
              query = `${name}:Any;${parent};${value}`;
            } else if (name === 'st_niche_category' && slotIndex === 1) {
              query = `${name}:${parent};${value};Niche enriched`;
            } else if (name === 'conservation_overlap' && slotIndex === 2) {
              query = `${name}:${parent};Any;${value}`;
            } else {
              query = `${name}:${parent};${value}`;
            }
            if (textsOf(query)[0] !== query) changed.push(query);
          }
        }
      }
    }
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

  it.each(['all', 'gene_name', 'external_id', 'ihc_patient_id', 'interaction'])(
    'stays unchecked for free-text field %s',
    (field) => {
      const { clauses, unchecked } = parseAdvancedQuery(snapshot, `${field}:abC-1`);
      expect(clauses[0]?.text).toBe(`${field}:abC-1`);
      expect(clauses[0]?.notice).toBe(
        `${field} takes any text here, so "abC-1" was not checked. HPA answers a value it doesn't know with no genes.`,
      );
      expect(unchecked).toEqual([{ field, value: 'abC-1' }]);
    },
  );

  it('normalizes checked dependent parts without an unchecked notice', () => {
    const { clauses, unchecked } = parseAdvancedQuery(
      snapshot,
      'normal_expression:liver;hepatocytes;high',
    );
    expect(clauses[0]?.text).toBe('normal_expression:Liver;Hepatocytes;High');
    expect(clauses[0]?.notice).toBeUndefined();
    expect(clauses[0]?.usesBundledOptions).toBe(true);
    expect(unchecked).toEqual([]);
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

  it('skips a blank middle part and still checks the later part', () => {
    expect(parseAdvancedQuery(snapshot, 'normal_expression:liver;;High')).toEqual({
      clauses: [
        {
          filter: 'advanced_query',
          text: 'normal_expression:Liver;High',
          applied: 'advanced_query "normal_expression:Liver;High"',
          usesBundledOptions: true,
        },
      ],
      unchecked: [],
    });
  });

  it.each(['chromosome:', 'chromosome:  ', 'chromosome:;', 'gene_name: , ;'])(
    'is refused when there is nothing else: %j',
    (query) => {
      expect(() => textsOf(query)).toThrow(refusal('in advanced_query has no value.'));
    },
  );
});

describe('dependent search fields', () => {
  it.each([
    ['protein_class:Enzymes', 'protein_class:Enzymes'],
    ['protein_class:Enzymes;Oxidoreductases', 'protein_class:Enzymes;Oxidoreductases'],
    ['protein_class:Enzymes;Any', 'protein_class:Enzymes;Any'],
    ['protein_class:Biomarker genes', 'protein_class:Biomarker genes'],
    ['normal_expression:Liver;High', 'normal_expression:Liver;High'],
    ['normal_expression:Liver;High,Medium', 'normal_expression:Liver;High,Medium'],
    ['normal_expression:Liver;Any', 'normal_expression:Liver;Any'],
    ['normal_expression:Liver;Any;High', 'normal_expression:Liver;Any;High'],
    ['normal_expression:Any;Any;High', 'normal_expression:Any;Any;High'],
    ['normal_expression:Any;High', 'normal_expression:Any;High'],
    ['normal_expression:Liver;Hepatocytes;High', 'normal_expression:Liver;Hepatocytes;High'],
    [
      'normal_expression:Colon;Enterocytes - Gradient;Ascending',
      'normal_expression:Colon;Enterocytes - Gradient;Ascending',
    ],
    [
      'normal_expression:Colon;Enterocytes - Organelle pattern;Yes',
      'normal_expression:Colon;Enterocytes - Organelle pattern;Yes',
    ],
    ['ce_enriched:Liver', 'ce_enriched:Liver'],
    ['ce_enriched:Liver;Hepatocytes_1', 'ce_enriched:Liver;Hepatocytes_1'],
    [
      'ce_enriched:Liver;Hepatocytes_1,Hepatocytes_2',
      'ce_enriched:Liver;Hepatocytes_1,Hepatocytes_2',
    ],
    ['ce_enriched:Liver;Any;Very high', 'ce_enriched:Liver;Any;Very high'],
    ['ce_enriched:Liver;Very high', 'ce_enriched:Liver;Any;Very high'],
    ['ce_enriched:Liver;Very high,High', 'ce_enriched:Liver;Any;Very high,High'],
    ['ce_enriched:Liver;Hepatocytes_1;Very high', 'ce_enriched:Liver;Hepatocytes_1;Very high'],
    ['st_niche_category:Any;Any;Niche enriched', 'st_niche_category:Any;Any;Niche enriched'],
    ['st_niche_category:Any;Niche enriched', 'st_niche_category:Any;Niche enriched'],
    [
      'st_niche_category:Hippocampus;Niche enriched',
      'st_niche_category:Hippocampus;Niche enriched',
    ],
    [
      'st_niche_category:Hippocampus;CA1;Niche enriched',
      'st_niche_category:Hippocampus;CA1;Niche enriched',
    ],
    [
      'st_niche_category:Hippocampus;Neuronal 2 (interneuron);Niche enriched',
      'st_niche_category:Hippocampus;Neuronal 2  (interneuron);Niche enriched',
    ],
    [
      'conservation_category:Tissue;Complete conservation (Tissue elevated)',
      'conservation_category:Tissue;Complete conservation (Tissue elevated)',
    ],
    [
      'conservation_category:Brain;Complete conservation (Region elevated)',
      'conservation_category:Brain;Complete conservation (Region elevated)',
    ],
    [
      'conservation_overlap:Tissue;Mouse;Complete overlap (Tissue elevated)',
      'conservation_overlap:Tissue;Mouse;Complete overlap (Tissue elevated)',
    ],
    [
      'conservation_overlap:Brain;Mouse;Complete overlap (Region elevated)',
      'conservation_overlap:Brain;Mouse;Complete overlap (Region elevated)',
    ],
    [
      'conservation_overlap:Brain;Any;Complete overlap (Region elevated)',
      'conservation_overlap:Brain;Any;Complete overlap (Region elevated)',
    ],
    ['uniprot_keyword:Disease;Epilepsy', 'uniprot_keyword:Disease;Epilepsy'],
    ['multiplex_tissue:Any;Salivary gland,Testis', 'multiplex_tissue:Any;Salivary gland,Testis'],
    ['multiplex_tissue:Kidney;Kidney;Podocytes', 'multiplex_tissue:Kidney;Kidney;Podocytes'],
    [
      'multiplex_tissue:Spermatocytes,Spermatogonia;Testis;Spermatocytes 1',
      'multiplex_tissue:Spermatocytes,Spermatogonia;Testis;Spermatocytes 1',
    ],
    ['multiplex_tissue:Any;Pancreas;Beta cells', 'multiplex_tissue:Any;Pancreas;Beta cells'],
    ['multiplex_tissue:Kidney;Any;Podocytes', 'multiplex_tissue:Kidney;Any;Podocytes'],
  ])('checks %s and sends %s', (query, expected) => {
    const parsed = parseAdvancedQuery(snapshot, query);
    expect(parsed.clauses.map(({ text }) => text)).toEqual([expected]);
    expect(parsed.unchecked).toEqual([]);
    expect(parsed.clauses[0]?.notice).toBeUndefined();
  });

  it.each([
    ['ce_enriched:Liver;Hepatocytes', 'Hepatocytes_1'],
    ['normal_expression:Liver', 'Expression'],
    ['normal_expression:Liver;Hepatocytes', 'Expression'],
    ['normal_expression:Any;Any', 'Expression'],
    ['normal_expression:Liver;Hepatocytes;Ascending', 'not a value'],
    ['normal_expression:Liver;Ascending', 'not a value'],
    ['normal_expression:Colon;Enterocytes - Gradient;High', 'not a value'],
    ['normal_expression:Liver;Enterocytes - Gradient;Ascending', 'not a value'],
    ['st_niche_category:Hippocampus', 'Category'],
    ['st_niche_category:Hippocampus;CA1', 'Category'],
    ['st_niche_category:Hippocampus;Any', 'Category'],
    ['st_niche_category:Hippocampus;CA1;Any', 'not a value'],
    ['st_niche_category:Niche enriched', 'Region'],
    ['protein_class:Biomarker genes;Oxidoreductases', 'Biomarker genes'],
    ['conservation_category:Tissue;Complete conservation (Region elevated)', 'Brain'],
    ['conservation_category:Brain;Complete conservation (Tissue elevated)', 'Tissue'],
    ['conservation_category:Brain', 'Category'],
    ['conservation_overlap:Tissue;Mouse;Complete overlap (Region elevated)', 'Brain'],
    ['conservation_overlap:Brain;Mouse', 'Category'],
    ['conservation_overlap:Brain;Complete overlap (Region elevated)', 'Species'],
    ['uniprot_keyword:Biological process;Epilepsy', 'Disease'],
    ['uniprot_keyword:Disease', 'Keyword'],
    ['multiplex_tissue:Kidney;Pancreas;Beta cells', 'Pancreas'],
    ['multiplex_tissue:Pancreas;Pancreas;Podocytes', 'Podocytes'],
    ['multiplex_tissue:Any;Pancreas;Podocytes', 'Podocytes'],
    ['multiplex_tissue:Sertoli cells;Testis;Spermatocytes 1', 'Spermatocytes 1'],
  ])('refuses %s', (query, detail) => {
    expect(() => textsOf(query)).toThrow(refusal(detail));
  });

  it('combines dependent fields with AND, NOT, quotes, and comma alternatives', () => {
    const { clauses } = parseAdvancedQuery(
      snapshot,
      'conservation_category:Brain;Complete conservation (Region elevated) AND ce_enriched:Liver;Very high NOT protein_class:\u201cEnzymes\u201d;Oxidoreductases',
    );
    expect(clauses.map(({ text }) => text)).toEqual([
      'conservation_category:Brain;Complete conservation (Region elevated)',
      'ce_enriched:Liver;Any;Very high',
      'NOT protein_class:Enzymes;Oxidoreductases',
    ]);
    expect(clauses.every(({ usesBundledOptions }) => usesBundledOptions)).toBe(true);
  });

  it('flags usesBundledOptions only when a bundled option was used', () => {
    expect(
      parseAdvancedQuery(snapshot, 'chromosome:7').clauses[0]?.usesBundledOptions,
    ).toBeUndefined();
    expect(
      parseAdvancedQuery(snapshot, 'uniprot_keyword:Disease;Epilepsy').clauses[0]
        ?.usesBundledOptions,
    ).toBeUndefined();
    expect(
      parseAdvancedQuery(
        snapshot,
        'conservation_category:Tissue;Complete conservation (Tissue elevated)',
      ).clauses[0]?.usesBundledOptions,
    ).toBeUndefined();
    expect(
      parseAdvancedQuery(
        snapshot,
        'conservation_category:Brain;Complete conservation (Region elevated)',
      ).clauses[0]?.usesBundledOptions,
    ).toBe(true);
  });

  it('adds a stale-release notice on misses when HPA serves a newer release than bundled options', () => {
    const newer = { ...snapshot, release: { version: '27.0', date: '2027-11-01' } };
    expect(() => parseAdvancedQuery(newer, 'ce_enriched:Liver;Hepatocytes')).toThrow(
      refusal(
        'Dependent search values are from release 26.0 and HPA now serves 27.0, so this one may have changed.',
      ),
    );
    // Live-derived uniprot_keyword misses do not carry the stale bundled-options warning.
    try {
      parseAdvancedQuery(newer, 'uniprot_keyword:Biological process;Epilepsy');
      expect.unreachable();
    } catch (error) {
      expect((error as Error).message).not.toContain('Dependent search values are from release');
    }
  });

  it('leaves a dependent value unchecked rather than refusing when a newer release adds an unknown parent', () => {
    const normal = snapshot.fields.get('normal_expression');
    const [firstSlot, ...restSlots] = normal?.slots ?? [];
    if (!normal || !firstSlot) throw new Error('normal_expression missing');
    const withNewTissue = {
      ...snapshot,
      release: { version: '27.0', date: '2027-11-01' },
      fields: new Map([
        ...snapshot.fields,
        [
          'normal_expression',
          {
            ...normal,
            slots: [
              { ...firstSlot, values: [...(firstSlot.values ?? []), 'Omentum'] },
              ...restSlots,
            ],
          },
        ],
      ]),
    };
    const parsed = parseAdvancedQuery(withNewTissue, 'normal_expression:Omentum;Mesothelial;High');
    expect(parsed.clauses[0]?.text).toBe('normal_expression:Omentum;Mesothelial;High');
    expect(parsed.clauses[0]?.notice).toContain('Dependent search values are from release 26.0');
    expect(parsed.clauses[0]?.notice).toContain('"Mesothelial"');
    expect(parsed.unchecked).toEqual([
      { field: 'normal_expression', value: 'Mesothelial' },
      { field: 'normal_expression', value: 'High' },
    ]);

    const mixed = parseAdvancedQuery(
      withNewTissue,
      'normal_expression:Liver,Omentum;Mesothelial;High',
    );
    expect(mixed.clauses[0]?.text).toBe('normal_expression:Liver,Omentum;Mesothelial;High');
    expect(mixed.unchecked).toEqual([
      { field: 'normal_expression', value: 'Mesothelial' },
      { field: 'normal_expression', value: 'High' },
    ]);
  });

  it('accepts Any as Subclass for protein_class entries that have no subclasses while still refusing other values', () => {
    expect(textsOf('protein_class:Biomarker genes;Any')).toEqual([
      'protein_class:Biomarker genes;Any',
    ]);
    expect(textsOf('protein_class:Predicted membrane proteins;any')).toEqual([
      'protein_class:Predicted membrane proteins;Any',
    ]);
    expect(textsOf('protein_class:Biomarker genes,Enzymes;Any')).toEqual([
      'protein_class:Biomarker genes,Enzymes;Any',
    ]);
    expect(() => textsOf('protein_class:Biomarker genes;Oxidoreductases')).toThrow(
      refusal('Biomarker genes has no Subclass'),
    );
  });

  it('accepts normal_expression:<tissue>;Any and <tissue>;Any;<level> for all 22 single-cell-type tissues and all 59 tissues', () => {
    const field = snapshot.fields.get('normal_expression');
    const tissues = (field?.slots[0]?.values ?? []).filter((value) => value !== 'Any');
    const cellsByTissue = field?.slots[1]?.dependent?.byParent;
    expect(tissues).toHaveLength(59);
    const singleCellTissues = tissues.filter(
      (tissue) => !(cellsByTissue?.get(tissue) ?? []).includes('Any'),
    );
    expect(singleCellTissues).toHaveLength(22);

    for (const tissue of tissues) {
      const anyOnly = parseAdvancedQuery(snapshot, `normal_expression:${tissue};Any`);
      expect(anyOnly.clauses[0]).toMatchObject({
        text: `normal_expression:${tissue};Any`,
        usesBundledOptions: true,
      });
      expect(anyOnly.clauses[0]?.notice).toBeUndefined();
      expect(anyOnly.unchecked).toEqual([]);

      const withLevel = parseAdvancedQuery(snapshot, `normal_expression:${tissue};any;high`);
      expect(withLevel.clauses[0]).toMatchObject({
        text: `normal_expression:${tissue};Any;High`,
        usesBundledOptions: true,
      });
      expect(withLevel.unchecked).toEqual([]);
    }

    for (const tissue of singleCellTissues) {
      const cell = cellsByTissue?.get(tissue)?.[0];
      expect(cell).toBeDefined();
      expect(() => textsOf(`normal_expression:${tissue}`)).toThrow(refusal('Expression'));
      expect(() => textsOf(`normal_expression:${tissue};${cell}`)).toThrow(refusal('Expression'));
    }
    expect(() => textsOf('normal_expression:Any;Any')).toThrow(refusal('Expression'));
    expect(textsOf('normal_expression:Heart muscle,Prostate;Any')).toEqual([
      'normal_expression:Heart muscle,Prostate;Any',
    ]);
    expect(textsOf('normal_expression:Stomach;Any;High,Medium')).toEqual([
      'normal_expression:Stomach;Any;High,Medium',
    ]);
  });

  it('accepts standalone, comma-separated, and Any;-prefixed protein_class subclasses while refusing wrong parents', () => {
    const subsByClass = snapshot.fields.get('protein_class')?.slots[1]?.dependent?.byParent;
    const allSubclasses = [
      ...new Set(
        Array.from(subsByClass?.values() ?? []).flatMap((list) =>
          list.filter((value) => value !== 'Any'),
        ),
      ),
    ];
    expect(allSubclasses).toHaveLength(181);

    for (const subclass of allSubclasses) {
      const standalone = parseAdvancedQuery(snapshot, `protein_class:${subclass}`);
      expect(standalone.clauses[0]).toMatchObject({
        text: `protein_class:${subclass}`,
        usesBundledOptions: true,
      });
      expect(standalone.clauses[0]?.notice).toBeUndefined();
      expect(standalone.unchecked).toEqual([]);

      const withAny = parseAdvancedQuery(snapshot, `protein_class:Any;${subclass}`);
      expect(withAny.clauses[0]).toMatchObject({
        text: `protein_class:Any;${subclass}`,
        usesBundledOptions: true,
      });
      expect(withAny.clauses[0]?.notice).toBeUndefined();
      expect(withAny.unchecked).toEqual([]);
    }

    expect(
      parseAdvancedQuery(snapshot, 'protein_class:Kinases,Oxidoreductases').clauses[0],
    ).toMatchObject({
      text: 'protein_class:Kinases,Oxidoreductases',
      usesBundledOptions: true,
    });
    expect(
      parseAdvancedQuery(snapshot, 'protein_class:Kinases,Biotech drugs').clauses[0],
    ).toMatchObject({
      text: 'protein_class:Kinases,Biotech drugs',
      usesBundledOptions: true,
    });
    expect(
      parseAdvancedQuery(snapshot, 'protein_class:any;kinases,biotech drugs').clauses[0],
    ).toMatchObject({
      text: 'protein_class:Any;Kinases,Biotech drugs',
      usesBundledOptions: true,
    });
    expect(
      textsOf(
        'chromosome:7 AND protein_class:\u201cKinases\u201d NOT protein_class:Any;Biotech drugs',
      ),
    ).toEqual(['chromosome:7', 'protein_class:Kinases', 'NOT protein_class:Any;Biotech drugs']);

    expect(() => textsOf('protein_class:Biomarker genes;Oxidoreductases')).toThrow(
      refusal('Biomarker genes has no Subclass'),
    );
    expect(() => textsOf('protein_class:Enzymes;Biotech drugs')).toThrow(
      refusal('FDA approved drug targets has "Biotech drugs".'),
    );
    expect(() => textsOf('protein_class:Kinasez')).toThrow(
      refusal('Did you mean Kinases or Ligase?', { nearest: ['Kinases', 'Ligase'] }),
    );
    expect(() => textsOf('protein_class:Any;NotASubclass')).toThrow(refusal('not a value'));
    expect(() => textsOf('protein_class:Any')).toThrow(refusal('Subclass'));
    expect(() => textsOf('protein_class:Any;Any')).toThrow(refusal('not a value'));
    expect(() => textsOf('protein_class:Kinases;Oxidoreductases')).toThrow(refusal('one too many'));

    const newer = { ...snapshot, release: { version: '27.0', date: '2027-11-01' } };
    expect(() => parseAdvancedQuery(newer, 'protein_class:Any;NotASubclass')).toThrow(
      refusal('Dependent search values are from release 26.0 and HPA now serves 27.0'),
    );
  });

  it('accepts uniprot_keyword:Any;<keyword> across all 3 categories while refusing standalone keywords', () => {
    const keywordsByCat = snapshot.fields.get('uniprot_keyword')?.slots[1]?.dependent?.byParent;
    const allKeywords = [...new Set(Array.from(keywordsByCat?.values() ?? []).flat())];
    expect(allKeywords).toHaveLength(507);

    for (const keyword of allKeywords) {
      const parsed = parseAdvancedQuery(snapshot, `uniprot_keyword:Any;${keyword}`);
      expect(parsed.clauses[0]?.text).toBe(`uniprot_keyword:Any;${keyword}`);
      expect(parsed.clauses[0]?.usesBundledOptions).toBeUndefined();
      expect(parsed.unchecked).toEqual([]);
    }

    expect(textsOf('uniprot_keyword:any;epilepsy,kinase')).toEqual([
      'uniprot_keyword:Any;Epilepsy,Kinase',
    ]);
    expect(() => textsOf('uniprot_keyword:Epilepsy')).toThrow(
      refusal(
        '"Epilepsy" is not a value of uniprot_keyword (Category), but one of its part Keyword. The parts stand in the order Category; Keyword, and Any leaves one open.',
      ),
    );
    expect(() => textsOf('uniprot_keyword:Any')).toThrow(refusal('Keyword'));
    expect(() => textsOf('uniprot_keyword:Any;Any')).toThrow(refusal('not a value'));
    expect(() => textsOf('uniprot_keyword:Any;NotAKeyword')).toThrow(refusal('not a value'));
    expect(() => textsOf('uniprot_keyword:Biological process;Epilepsy')).toThrow(
      refusal('Disease'),
    );

    const newer = { ...snapshot, release: { version: '27.0', date: '2027-11-01' } };
    try {
      parseAdvancedQuery(newer, 'uniprot_keyword:Any;NotAKeyword');
      expect.unreachable();
    } catch (error) {
      expect((error as Error).message).not.toContain('Dependent search values are from release');
    }
  });

  it('appends ", and Any leaves one open" only when every skipped slot accepts Any', () => {
    // Skipped slot 0 (Data) does NOT accept Any even though slot 1 (Species) does.
    try {
      textsOf('conservation_overlap:Mouse');
      expect.unreachable();
    } catch (error) {
      const message = (error as Error).message;
      expect(message).toContain('one of its part Species');
      expect(message).toContain('Data; Species; Category.');
      expect(message).not.toContain('and Any leaves one open');
    }

    // Skipped slot 0 (Tissue) of ce_enriched does NOT accept Any even though slot 1 does.
    try {
      textsOf('ce_enriched:Very high');
      expect.unreachable();
    } catch (error) {
      const message = (error as Error).message;
      expect(message).toContain('one of its part Enrichment');
      expect(message).not.toContain('and Any leaves one open');
    }

    // Reversed order (holder is an earlier slot, nothing skipped): never suggests Any.
    try {
      textsOf('tissue_category_rna:Liver;Liver');
      expect.unreachable();
    } catch (error) {
      const message = (error as Error).message;
      expect(message).toContain('one of its part Tissue');
      expect(message).not.toContain('and Any leaves one open');
    }

    // Skipped slot 1 (Species) DOES accept Any.
    expect(() => textsOf('conservation_overlap:Brain;Complete overlap (Region elevated)')).toThrow(
      refusal('Data; Species; Category, and Any leaves one open.'),
    );
  });

  it('refuses mixing Any with concrete parent values in protein_class and uniprot_keyword slot 0', () => {
    for (const bad of [
      'protein_class:Enzymes,Any',
      'protein_class:Any,Enzymes',
      'protein_class:Enzymes,Any;Biotech drugs',
      'protein_class:Any,Enzymes;Kinases',
      'protein_class:Enzymes,Transporters,Any;Kinases',
      'uniprot_keyword:Biological process,Any;Epilepsy',
      'uniprot_keyword:Any,Disease;Epilepsy',
    ]) {
      expect(() => textsOf(bad), bad).toThrow(refusal('cannot combine Any with another value'));
    }

    // Valid controls remain accepted: Any alone, multi-concrete parents, and native Any combinations.
    expect(textsOf('protein_class:Any;Kinases')).toEqual(['protein_class:Any;Kinases']);
    expect(textsOf('protein_class:Enzymes,Transporters')).toEqual([
      'protein_class:Enzymes,Transporters',
    ]);
    expect(textsOf('uniprot_keyword:Any;Epilepsy')).toEqual(['uniprot_keyword:Any;Epilepsy']);
    expect(textsOf('normal_expression:Liver;Hepatocytes,Any;High')).toEqual([
      'normal_expression:Liver;Hepatocytes,Any;High',
    ]);
  });
});
