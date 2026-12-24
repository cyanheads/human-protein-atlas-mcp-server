/**
 * @fileoverview Reads the cells of a search row. HPA sends numbers as text in some
 * columns and as numbers in others. A cell without a value reads as undefined,
 * never as zero.
 * @module services/atlas/column-values
 */

import type { ColumnValue } from './types.js';

/** Undefined for no value, and for text such as `Not detected`, which `textOf` reads. */
export function numberOf(value: ColumnValue): number | undefined {
  if (typeof value === 'number') return value;
  // Number('') is 0.
  if (typeof value !== 'string' || value.trim() === '') return;
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}

export function textOf(value: ColumnValue): string | undefined {
  if (typeof value === 'number') return String(value);
  if (typeof value !== 'string') return;
  return value.trim() || undefined;
}

/** A single value is a list of one. */
export function listOf(value: ColumnValue): readonly string[] {
  if (Array.isArray(value)) return value;
  const text = textOf(value);
  return text === undefined ? [] : [text];
}

/** Named values, such as the tissues a gene is elevated in, in HPA's order. */
export function namedNumbersOf(value: ColumnValue): readonly { name: string; value?: number }[] {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return [];
  return Object.entries(value).map(([name, cell]) => {
    const number = typeof cell === 'string' ? numberOf(cell) : undefined;
    return { name, ...(number !== undefined && { value: number }) };
  });
}
