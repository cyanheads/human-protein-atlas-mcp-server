/**
 * @fileoverview Unit tests for the standalone 26-code TCGA study table and resolver.
 * @module tests/services/cell-lines/tcga-studies.test
 */

import { describe, expect, it } from 'vitest';
import {
  resolveTcgaStudy,
  TCGA_STUDIES,
  tcgaStudyName,
} from '@/services/cell-lines/tcga-studies.js';
import { CANCERS } from '@/services/vocabulary/cancer-crosswalk.js';

const ALL_26_CODES = [
  'BLCA',
  'BRCA',
  'CESC',
  'CHOL',
  'COAD',
  'ESCA',
  'GBM',
  'HNSC',
  'KICH',
  'KIRC',
  'KIRP',
  'LAML',
  'LGG',
  'LIHC',
  'LUAD',
  'LUSC',
  'OV',
  'PAAD',
  'PRAD',
  'READ',
  'SARC',
  'SKCM',
  'STAD',
  'TGCT',
  'THCA',
  'UCEC',
] as const;

describe('TCGA_STUDIES', () => {
  it('covers all 26 TCGA codes while leaving CANCERS[].tcga at HPA 21-label crosswalk', () => {
    expect(TCGA_STUDIES.map(({ code }) => code)).toEqual([...ALL_26_CODES]);
    const crosswalkCount = CANCERS.reduce((sum, entry) => sum + entry.tcga.length, 0);
    expect(crosswalkCount).toBe(21);
  });

  it.each([
    ['CHOL', 'Cholangiocarcinoma'],
    ['ESCA', 'Esophageal Carcinoma'],
    ['LAML', 'Acute Myeloid Leukemia'],
    ['LGG', 'Brain Lower Grade Glioma'],
    ['SARC', 'Sarcoma'],
  ] as const)('maps the extra code %s to %s', (code, name) => {
    expect(tcgaStudyName(code)).toBe(name);
    expect(resolveTcgaStudy(code.toLowerCase())).toEqual({ code, name });
    expect(resolveTcgaStudy(name.toLowerCase())).toEqual({ code, name });
  });

  it('resolves codes case-insensitively, full names folded, and unambiguous aliases', () => {
    expect(resolveTcgaStudy('luad')).toEqual({ code: 'LUAD', name: 'Lung Adenocarcinoma' });
    expect(resolveTcgaStudy('  Lung Adenocarcinoma  ')).toEqual({
      code: 'LUAD',
      name: 'Lung Adenocarcinoma',
    });
    expect(resolveTcgaStudy('Ovarian Serous Cystadenocarcinoma')).toEqual({
      code: 'OV',
      name: 'Ovary Serous Cystadenocarcinoma',
    });
    expect(resolveTcgaStudy('ccRCC')).toEqual({
      code: 'KIRC',
      name: 'Kidney Renal Clear Cell Carcinoma',
    });
    expect(resolveTcgaStudy('AML')).toEqual({
      code: 'LAML',
      name: 'Acute Myeloid Leukemia',
    });
    expect(resolveTcgaStudy('')).toBeUndefined();
    expect(resolveTcgaStudy('NOT_A_CODE')).toBeUndefined();
  });

  it('falls back to the code itself for an unseen future TCGA code', () => {
    expect(tcgaStudyName('UVM')).toBe('UVM');
  });
});
