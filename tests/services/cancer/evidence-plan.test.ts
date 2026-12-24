/**
 * @fileoverview Tests for which evidence covers a cancer, under which labels, and what
 * the notice says of the rest.
 * @module tests/services/cancer/evidence-plan.test
 */

import { describe, expect, it } from 'vitest';
import { type Evidence, planEvidence } from '@/services/cancer/evidence-plan.js';
import { TEST_SNAPSHOT } from '../../helpers/request-scope.js';

const plan = (cancer?: string, asked?: readonly Evidence[]) =>
  planEvidence(TEST_SNAPSHOT, asked, cancer);

const labelsOf = ({ cptac, staining, tcga }: ReturnType<typeof plan>) => ({
  tcga: tcga.map(({ label }) => label),
  cptac: cptac.map(({ label }) => label),
  staining,
});

it('every cancer is 21 of TCGA, 11 of CPTAC, and 20 in the staining', () => {
  const all = plan();
  expect(all.tcga).toHaveLength(21);
  expect(all.tcga.filter(({ validated }) => validated)).toHaveLength(10);
  expect(all.cptac).toHaveLength(11);
  expect(all.staining).toHaveLength(20);
  expect(all).toMatchObject({ notCovered: [], notices: [] });
  expect(plan(undefined, ['rna', 'survival']).evidence).toEqual(['survival', 'rna']);
});

describe('a cancer by its plain name', () => {
  it.each([
    [
      'Lung Cancer',
      ['Lung Adenocarcinoma', 'Lung Squamous Cell Carcinoma'],
      ['Lung adenocarcinoma', 'Lung Squamous Cell Carcinoma'],
      'lung cancer',
    ],
    [
      'kidney cancer',
      [
        'Kidney Chromophobe',
        'Kidney Renal Clear Cell Carcinoma',
        'Kidney Renal Papillary Cell Carcinoma',
      ],
      ['Renal cell carcinoma'],
      'renal cancer',
    ],
    [
      'Head‑and‑neck cancer',
      ['Head and Neck Squamous Cell Carcinoma'],
      ['Head and Neck Squamous Cell Carcinoma'],
      'head and neck cancer',
    ],
  ])('is read under every label for it: %s', (cancer, tcga, cptac, staining) => {
    expect(labelsOf(plan(cancer))).toEqual({ tcga, cptac, staining: [staining] });
    expect(plan(cancer).notices).toEqual([]);
  });

  it('that one dataset lacks is not covered by it', () => {
    const { notCovered, notices } = plan('breast cancer');
    expect(notCovered).toEqual([{ cancer: 'breast cancer', evidence: 'tumor_vs_normal' }]);
    expect(notices).toEqual([
      'tumor_vs_normal does not cover breast cancer, which survival, staining, and rna cover.',
      "The cancer page of a gene at HPA also compares tumors with adjacent tissue in ProteinTalks DB data, whose terms don't let this server pass it on.",
    ]);
  });
});

it('data that this server leaves out is named only beside the kind it would add to', () => {
  expect(plan('carcinoid', ['survival', 'rna', 'staining']).notices).toEqual([
    'survival and rna do not cover carcinoid, which staining covers.',
  ]);
});

describe("a dataset's own label", () => {
  it('that two datasets share is read in both, and in no other', () => {
    expect(labelsOf(plan('LUAD'))).toEqual({
      tcga: ['Lung Adenocarcinoma'],
      cptac: ['Lung adenocarcinoma'],
      staining: [],
    });
  });

  it.each([
    ['Kidney Chromophobe', 'tumor_vs_normal and staining under renal cancer', 'them'],
    ['PDAC', 'survival, staining, and rna under pancreatic cancer', 'them'],
    ['Endometrioid AC', 'survival, staining, and rna under endometrial cancer', 'them'],
    ['Thyroid Carcinoma', 'staining under thyroid cancer', 'it'],
    ['RCC', 'survival, staining, and rna under renal cancer', 'them'],
    ['ccRCC', 'tumor_vs_normal and staining under renal cancer', 'them'],
    // CPTAC has colon tumors under this name, and no rectal ones.
    ['rectal cancer', 'staining under colorectal cancer', 'it'],
  ])('gives the plain name the rest is filed under: %s', (cancer, filed, what) => {
    expect(plan(cancer).notices.at(-1)).toBe(
      `HPA files ${filed}: pass that as cancer to read ${what}.`,
    );
  });
});

it.each([
  ['esophageal cancer', []],
  ['NSCLC', ['Lung Adenocarcinoma', 'Lung Squamous Cell Carcinoma', 'lung cancer']],
  ['high-grade serous ovarian cancer', ['Ovary Serous Cystadenocarcinoma', 'ovarian cancer']],
])('a cancer in no dataset is refused, with the nearest there are: %s', (cancer, nearest) => {
  expect(() => plan(cancer)).toThrow(
    expect.objectContaining({
      data: expect.objectContaining({
        reason: 'unknown_name',
        field: 'cancer',
        value: cancer,
        nearest,
      }),
    }),
  );
});
