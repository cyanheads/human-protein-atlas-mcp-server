/**
 * @fileoverview Tests for what an answer carries beside its data: credits, caveats,
 * comparability, and the notice.
 * @module tests/shared/credits.test
 */

import { createMockContext, getEnrichment } from '@cyanheads/mcp-ts-core/testing';
import { describe, expect, it } from 'vitest';
import { type AnswerFacts, caveatsFor, comparability } from '@/mcp-server/shared/caveats.js';
import {
  type CreditKey,
  creditLine,
  genePageUrl,
  releaseHost,
} from '@/mcp-server/shared/credits.js';
import { baseTrailer, finishAnswer, searchTrailer } from '@/mcp-server/shared/enrichment.js';
import { VALUE_SOURCES, type ValueSource } from '@/services/vocabulary/sources.js';
import { createScope } from '../helpers/request-scope.js';

const RELEASE = { version: '26.0', date: '2026-11-11' };
const ATLAS =
  'Human Protein Atlas (v26.proteinatlas.org), CC BY 4.0. Cite Uhlén M et al., Science 2015, doi:10.1126/science.1260419.';

describe('the credit line', () => {
  it('is the atlas and its paper for data without a credit of its own', () => {
    expect(creditLine(RELEASE, [])).toBe(ATLAS);
    const plain: CreditKey[] = [
      'tissue_rna_hpa',
      'tissue_protein_ms',
      'cell_type_protein_ms',
      'tissue_protein_ihc',
    ];
    expect(creditLine(RELEASE, plain)).toBe(ATLAS);
  });

  it.each<[CreditKey, readonly string[]]>([
    ['tissue_rna', ['GTEx v8', 'not the most current GTEx release', 'gtexportal.org']],
    ['tissue_rna_gtex', ['GTEx v8', 'not the most current GTEx release', 'gtexportal.org']],
    ['tissue_rna_fantom', ['FANTOM5', 'CC BY 4.0']],
    ['cell_type_rna', ['Karlsson M', 'doi:10.1126/sciadv.abh2169', 'Tabula Sapiens']],
    ['brain_cell_type_rna', ['Karlsson M', 'doi:10.1126/sciadv.abh2169', 'Tabula Sapiens']],
    ['brain_region_rna', ['Sjöstedt E', 'doi:10.1126/science.aay5947']],
    ['immune_cell_rna', ['Uhlen M', 'doi:10.1126/science.aax9198']],
    ['cell_line_rna', ['Jin H', 'doi:10.1038/s41467-023-41132-w', 'DepMap']],
    ['subcellular', ['Thul PJ', 'doi:10.1126/science.aal3321']],
    ['cell_pictures', ['Thul PJ', 'doi:10.1126/science.aal3321']],
    ['cancer_rna', ['Uhlen M', 'doi:10.1126/science.aan2507', 'TCGA']],
    ['survival', ['Uhlen M', 'doi:10.1126/science.aan2507', 'TCGA']],
    ['tumor_vs_normal', ['CPTAC', 'CC BY 4.0']],
    ['plasma', ['Álvez MB', 'doi:10.1126/science.adx2678']],
    [
      'protein_classes',
      ['UniProt (CC BY 4.0)', 'IUPHAR (CC BY-SA 4.0)', 'TCDB (CC BY-SA 3.0)', 'TFClass'],
    ],
    ['partners', ['IntAct', 'BioGRID (MIT)', 'BioPlex', 'OpenCell', 'RoseTTAFold2-PPI']],
  ])('of %s adds its own', (key, words) => {
    const line = creditLine(RELEASE, [key]);
    expect(line.startsWith(`${ATLAS} `)).toBe(true);
    const added = line.slice(ATLAS.length);
    for (const word of words) expect(added).toContain(word);
  });

  it('has each credit once, in one order whatever the order of the data', () => {
    const keys: CreditKey[] = [
      'survival',
      'brain_cell_type_rna',
      'cell_type_rna',
      'cancer_rna',
      'subcellular',
      'tissue_rna_gtex',
      'cell_pictures',
      'tissue_rna',
    ];
    const line = creditLine(RELEASE, keys);
    expect(creditLine(RELEASE, [...keys.toReversed(), ...keys])).toBe(line);
    for (const once of ['GTEx v8', 'sciadv.abh2169', 'science.aal3321', 'science.aan2507']) {
      expect(line.split(once)).toHaveLength(2);
    }
  });

  it('names the release in use', () => {
    expect(creditLine({ version: '27.1', date: '2027-06-01' }, [])).toContain(
      '(v27.proteinatlas.org)',
    );
    expect(releaseHost(RELEASE)).toBe('v26.proteinatlas.org');
  });
});

describe("the address of a gene's page", () => {
  const TP53 = { ensemblId: 'ENSG00000141510', symbol: 'TP53' };

  it('is of the release, with a plus sign for a space', () => {
    expect(genePageUrl(RELEASE, TP53)).toBe('https://v26.proteinatlas.org/ENSG00000141510-TP53');
    expect(genePageUrl(RELEASE, TP53, 'tissue/adipose tissue')).toBe(
      'https://v26.proteinatlas.org/ENSG00000141510-TP53/tissue/adipose+tissue',
    );
  });

  it('has any other sign encoded', () => {
    const odd = { ensemblId: 'ENSG00000000001', symbol: 'HLA/A?#' };
    expect(genePageUrl(RELEASE, odd, 'single cell/b+c&d')).toBe(
      'https://v26.proteinatlas.org/ENSG00000000001-HLA%2FA%3F%23/single+cell/b%2Bc%26d',
    );
  });
});

const INSIDE =
  'Compare names inside this block only. HPA normalizes each source separately, so the same unit in two sources is not the same scale.';

describe('what the values of a block can be compared with', () => {
  const numeric = VALUE_SOURCES.filter((source) => source !== 'tissue_protein_ihc');

  it.each(numeric)('is the same block for %s', (source) => {
    expect(comparability(source).startsWith(INSIDE)).toBe(true);
  });

  it.each<ValueSource>(['tissue_protein_ms', 'cell_type_protein_ms'])(
    'says that %s has one donor',
    (source) => {
      expect(comparability(source)).toBe(
        `${INSIDE} From one female donor, so there is no testis or prostate. A missing value means not measured, not zero.`,
      );
    },
  );

  it('says that tissue_rna is the higher of two', () => {
    expect(comparability('tissue_rna')).toBe(
      `${INSIDE} Each value is the higher of HPA and GTEx. Name tissue_rna_hpa and tissue_rna_gtex to see whether they agree.`,
    );
  });

  it.each<ValueSource>(['tissue_rna_hpa', 'cell_type_rna', 'cell_line_rna'])(
    'has nothing more to say about %s',
    (source) => {
      expect(comparability(source)).toBe(INSIDE);
    },
  );

  it('says that staining is only ordered', () => {
    const said = comparability('tissue_protein_ihc');
    expect(said).toContain('not detected, low, medium, high');
    expect(said).toContain('A missing level means not assessed.');
    expect(said).not.toContain(INSIDE);
  });
});

describe('the caveats', () => {
  const ENRICHED =
    "Enriched means at least four times any other name in this source's class list. Group enriched means that of a few names together against the rest, so one of them can be close to another. Neither means absent elsewhere.";
  const RELATIVE =
    'A class is relative to its own list of names: a gene can be enriched among tissues and unspecific among cell types.';
  const SECRETED =
    'A protein secreted to blood can give a signal far from the cells that make it. Check secretome_location for each gene.';
  const ANNOTATORS =
    "HPA's annotators see RNA data when they set the staining profile, so staining does not independently confirm RNA.";

  const caveats = (facts: Partial<AnswerFacts>) =>
    caveatsFor({ classes: [], secretedToBlood: false, sources: [], ...facts });
  const classed = (...names: string[]) =>
    names.map((name) => ({ class: name, source: 'tissue_rna' as const }));

  it('are none for an answer without a reason for one', () => {
    expect(caveats({})).toEqual([]);
    expect(caveats({ sources: ['tissue_rna', 'cell_type_rna'] })).toEqual([]);
  });

  it.each(['Tissue enriched', 'Group enriched', 'Cell type enriched', 'Lineage enriched'])(
    'explain %s',
    (name) => {
      expect(caveats({ classes: classed('Low tissue specificity', name) })).toEqual([ENRICHED]);
    },
  );

  it.each([
    'Tissue enhanced',
    'Low tissue specificity',
    'Not detected',
    'Not detected in immune cells',
  ])('leave %s alone', (name) => {
    expect(caveats({ classes: classed(name) })).toEqual([]);
  });

  it('say that classes of two sources differ', () => {
    const classes = [
      { class: 'Tissue enhanced', source: 'tissue_rna' as const },
      { class: 'Low cell type specificity', source: 'cell_type_rna' as const },
    ];
    expect(caveats({ classes })).toEqual([RELATIVE]);
  });

  it('warn of a protein in blood only where protein is shown', () => {
    for (const source of [
      'tissue_protein_ihc',
      'tissue_protein_ms',
      'cell_type_protein_ms',
    ] as const) {
      expect(caveats({ secretedToBlood: true, sources: [source] })).toEqual([SECRETED]);
      expect(caveats({ secretedToBlood: false, sources: [source] })).toEqual([]);
    }
    expect(caveats({ secretedToBlood: true, sources: ['tissue_rna'] })).toEqual([]);
  });

  it('say that staining does not confirm RNA, when both are shown', () => {
    expect(caveats({ sources: ['tissue_protein_ihc', 'cell_line_rna'] })).toEqual([ANNOTATORS]);
    expect(caveats({ sources: ['tissue_protein_ihc', 'tissue_protein_ms'] })).toEqual([]);
    expect(caveats({ sources: ['tissue_protein_ms', 'tissue_rna'] })).toEqual([]);
  });

  it('come in one order, each once', () => {
    expect(
      caveats({
        classes: [
          ...classed('Tissue enriched', 'Group enriched'),
          { class: 'Cell type enriched', source: 'cell_type_rna' },
        ],
        secretedToBlood: true,
        sources: ['cell_type_rna', 'tissue_protein_ms', 'tissue_rna', 'tissue_protein_ihc'],
      }),
    ).toEqual([ENRICHED, RELATIVE, SECRETED, ANNOTATORS]);
  });
});

describe('the end of an answer', () => {
  it('writes the credit and one notice, with what was learned meanwhile', () => {
    const ctx = createMockContext();
    const scope = createScope({ ctx });
    scope.notices.push('First.', 'Second.', 'First.');
    finishAnswer(scope, ['plasma']);
    expect(getEnrichment(ctx)).toEqual({});

    scope.notices.push('Third.');
    for (const write of scope.endings) write();
    expect(getEnrichment(ctx)).toEqual({
      credit: `${ATLAS} Plasma disease profiles: Álvez MB et al., Science 2025, doi:10.1126/science.adx2678.`,
      notice: 'First. Second. Third.',
    });
  });

  it('writes no notice when there is none', () => {
    const ctx = createMockContext();
    const scope = createScope({ ctx });
    finishAnswer(scope, []);
    for (const write of scope.endings) write();
    expect(getEnrichment(ctx)).toEqual({ credit: ATLAS });
  });

  it("renders the caller's text as text", () => {
    expect(baseTrailer.notice.render('No gene is named "<b>*x*</b>".')).toBe(
      '**Notice:** No gene is named "\\<b>\\*x\\*\\</b>".',
    );
    expect(searchTrailer.applied_filters.render('tissue: a | b_')).toBe(
      '**Filters:** tissue: a \\| b\\_',
    );
  });
});
