/**
 * @fileoverview Tests for reading one gene's evidence in cancer: a result, a cohort or
 * cancer without one, and a cell HPA sends in another form, which must never read alike.
 * @module tests/services/cancer/gene-evidence.test
 */

import { describe, expect, it } from 'vitest';
import { joinRows } from '@/services/atlas/search-rows.js';
import type { AntibodyRecord, CancerStaining, ColumnValue } from '@/services/atlas/types.js';
import {
  readSurvival,
  readTumorChanges,
  readTumorStaining,
  survivalCohorts,
} from '@/services/cancer/gene-evidence.js';
import { prognostic, survivalHeader, unprognostic } from '../../helpers/cancer-rows.js';

const LIVER = survivalCohorts([{ label: 'Liver Hepatocellular Carcinoma', validated: true }]);
const HEADERS = {
  tcga: survivalHeader('Liver Hepatocellular Carcinoma (TCGA)'),
  validation: survivalHeader('Liver Hepatocellular Carcinoma (validation)'),
};

/** Reads both cohorts of liver cancer. One that is left out is a column HPA didn't send. */
function read(cells: { readonly tcga?: unknown; readonly validation?: unknown }) {
  const sent = Object.entries(cells).map(([cohort, cell]) => [
    HEADERS[cohort as keyof typeof HEADERS],
    cell as ColumnValue,
  ]);
  const { rows } = joinRows(
    [[{ Ensembl: 'ENSG00000163631', ...Object.fromEntries(sent) }]],
    new Map([
      ['eg', ['Ensembl']],
      ...LIVER.map(({ cohort, column }): [string, string[]] => [column, [HEADERS[cohort]]]),
    ]),
  );
  const [row] = rows;
  if (!row) throw new Error('No row was read.');
  const { notTested, results } = readSurvival(row, LIVER);
  return {
    notTested: notTested.map(({ cohort }) => cohort),
    results: results.map(({ cancer, column, ...result }) => result),
  };
}

describe('a survival cell', () => {
  it('is asked for in the validation cohort only where there is one', () => {
    expect(LIVER.map(({ column }) => column)).toEqual([
      'prognostic_Liver_Hepatocellular_Carcinoma_(TCGA)',
      'prognostic_Liver_Hepatocellular_Carcinoma_(validation)',
    ]);
    expect(survivalCohorts([{ label: 'Kidney Chromophobe', validated: false }])).toHaveLength(1);
  });

  it('with a result is one, and one without is not tested', () => {
    expect(read({ tcga: unprognostic('1.32e-2'), validation: null })).toEqual({
      results: [
        { cohort: 'tcga', verdict: 'unprognostic', logRankP: 0.0132, logRankPText: '1.32e-2' },
      ],
      notTested: ['validation'],
    });
  });

  it('in a column HPA did not send is neither a result nor untested', () => {
    expect(read({ tcga: null })).toEqual({ results: [], notTested: ['tcga'] });
    expect(read({})).toEqual({ results: [], notTested: [] });
  });

  const known = prognostic('favorable', 'potential', '1e-5');
  it.each([
    ['text', 'unprognostic (1.32e-2)'],
    ['blank text', ''],
    ['a number', 0.0132],
    ['a list', ['unprognostic']],
    ['an empty object', {}],
    ['a verdict that is text', { ...known, is_prognostic: 'true' }],
    ['no p', { ...known, p_val: undefined }],
    ['a blank p', unprognostic('')],
    ['a p that is no number', unprognostic('NA')],
    ['no direction', { ...known, 'prognostic type': undefined }],
    ['another direction', { ...known, 'prognostic type': 'mixed' }],
    ['no strength', { ...known, prognostic: undefined }],
    ['another strength', { ...known, prognostic: 'prognostic' }],
  ])('in another form is refused, not read as untested: %s', (_, tcga) => {
    expect(() => read({ tcga, validation: null })).toThrow(
      expect.objectContaining({ data: expect.objectContaining({ reason: 'upstream_changed' }) }),
    );
  });
});

it('a fold change of zero is a value, and a cancer without one is not measured', () => {
  const labels = [
    { label: 'Colon adenocarcinoma', file: 'Colon AC' },
    { label: 'Liver hepatocellular carcinoma', file: 'Liver HC' },
  ];
  const change = { adjustedP: 1, adjustedPText: '1', log2FoldChange: 0 };
  expect(readTumorChanges([{ cancerFileLabel: 'Liver HC', ...change }], labels)).toEqual({
    results: [{ cancer: 'Liver hepatocellular carcinoma', ...change }],
    notMeasured: ['Colon adenocarcinoma'],
  });
});

describe('tumor staining', () => {
  const counts = (cancer: string, high: number, notDetected: number): CancerStaining => ({
    cancer,
    high,
    medium: 0,
    low: 0,
    notDetected,
  });
  const antibody = (id: string, ...tumorStaining: CancerStaining[]): AntibodyRecord => ({
    id,
    cellLines: [],
    tumorStaining,
    validation: [],
  });

  it('stands in the order asked, without a cancer the gene was not stained in', () => {
    const [glioma, lymphoma] = [counts('glioma', 0, 12), counts('lymphoma', 0, 12)];
    expect(readTumorStaining([glioma, lymphoma], ['lymphoma', 'carcinoid', 'glioma'])).toEqual({
      results: [lymphoma, glioma],
    });
  });

  it('is from the antibody with the same counts in every cancer, asked for or not', () => {
    const published = [counts('glioma', 0, 12), counts('lymphoma', 5, 7)];
    const alikeInOne = antibody('A', counts('glioma', 0, 12), counts('lymphoma', 0, 12));
    const alikeInAll = antibody('B', counts('lymphoma', 5, 7), counts('glioma', 0, 12));
    const notUsedOnIt = antibody('C', counts('lymphoma', 5, 7));
    const notUsed = antibody('D');
    expect(
      readTumorStaining(published, ['glioma'], [alikeInOne, alikeInAll, notUsedOnIt, notUsed]),
    ).toEqual({
      antibody: alikeInAll,
      results: [counts('glioma', 0, 12)],
      others: [{ antibody: alikeInOne, results: [counts('glioma', 0, 12)] }],
    });
  });

  it('has no antibody when none has the same counts, and lists them all', () => {
    const other = antibody('A', counts('glioma', 1, 11));
    expect(readTumorStaining([counts('glioma', 0, 12)], ['glioma'], [other])).toEqual({
      results: [counts('glioma', 0, 12)],
      others: [{ antibody: other, results: other.tumorStaining }],
    });
  });
});
