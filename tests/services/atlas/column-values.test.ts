/**
 * @fileoverview Tests for reading the cells of a search row: a zero, no value, and a
 * column HPA didn't send are three different things.
 * @module tests/services/atlas/column-values.test
 */

import { describe, expect, it } from 'vitest';
import { listOf, namedNumbersOf, numberOf, textOf } from '@/services/atlas/column-values.js';
import type { ColumnValue } from '@/services/atlas/types.js';
import { SEARCH_ROWS } from '../../helpers/fixtures.js';

/** A captured cell. */
function cell(gene: string, header: string): ColumnValue {
  const row = SEARCH_ROWS.find((candidate) => candidate.Gene === gene);
  if (!row || !Object.hasOwn(row, header)) throw new Error(`${gene} has no "${header}".`);
  return row[header] ?? null;
}

const LIVER = 'Tissue RNA - liver [nTPM]';
const TAU = 'TAU score - Tissue';
const ELEVATED = 'RNA tissue specific nTPM';

describe('numberOf', () => {
  it.each<[gene: string, header: string, number | undefined]>([
    ['ALB', LIVER, 198_523.8],
    ['SLC30A8', LIVER, 0],
    ['OR4F5', LIVER, 0],
    ['CYP3A4', 'Interactions', 16],
    ['CYP3A4', TAU, 0.93],
    ['OR4F5', TAU, undefined], // It says "Not detected".
    ['OR4F5', 'RNA tissue specificity score', undefined], // It has no value.
    ['OR4F5', 'Interactions', undefined],
  ])('reads the %s value of %s as %s', (gene, header, expected) => {
    expect(numberOf(cell(gene, header))).toBe(expected);
  });

  it.each<[ColumnValue, number | undefined]>([
    [0, 0],
    ['0', 0],
    ['2.67e-2', 0.0267],
    ['-1.5', -1.5],
    ['', undefined],
    [' ', undefined],
    [null, undefined],
    ['NaN', undefined],
    ['Infinity', undefined],
    [['3'], undefined],
    [{ liver: '3' }, undefined],
  ])('reads %j as %s', (value, expected) => {
    expect(numberOf(value)).toBe(expected);
  });
});

describe('textOf', () => {
  it.each<[ColumnValue, string | undefined]>([
    ['Not detected', 'Not detected'],
    [' Tissue enriched ', 'Tissue enriched'],
    ['0.0', '0.0'],
    [0, '0'],
    ['', undefined],
    [null, undefined],
    [['a'], undefined],
  ])('reads %j as %j', (value, expected) => {
    expect(textOf(value)).toBe(expected);
  });
});

describe('listOf', () => {
  it('reads the antibodies of a gene, and none where there is no value', () => {
    expect(listOf(cell('SLC30A8', 'Antibody'))).toEqual(['HPA065953', 'HPA076165']);
    expect(listOf(cell('OR4F5', 'Antibody'))).toEqual([]);
    expect(listOf(cell('ALB', 'Gene synonym'))).toEqual([]);
  });

  it('takes a single value for a list of one', () => {
    expect(listOf('Cytosol')).toEqual(['Cytosol']);
    expect(listOf('')).toEqual([]);
  });
});

describe('namedNumbersOf', () => {
  it('reads the tissues a gene is elevated in', () => {
    expect(namedNumbersOf(cell('SLC30A8', ELEVATED))).toEqual([{ name: 'pancreas', value: 49.4 }]);
    expect(namedNumbersOf(cell('OR4F5', ELEVATED))).toEqual([]);
  });

  it('keeps the order, a zero, and a name without a value', () => {
    expect(namedNumbersOf({ liver: '1.5', kidney: null, brain: '0.0' })).toEqual([
      { name: 'liver', value: 1.5 },
      { name: 'kidney' },
      { name: 'brain', value: 0 },
    ]);
  });

  it.each<[ColumnValue]>([['liver'], [4], [['liver']], [null]])('reads no names in %j', (value) => {
    expect(namedNumbersOf(value)).toEqual([]);
  });
});
