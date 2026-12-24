/**
 * @fileoverview The value a gene has at a place, read from a search row. Staining
 * levels are compared by their order alone.
 * @module services/gene-search/place-values
 */

import { numberOf, textOf } from '@/services/atlas/column-values.js';
import type { SearchRow } from '@/services/atlas/types.js';
import { readLevel } from '@/services/expression/staining.js';
import { SOURCES, STAINING_LEVELS, type StainingLevel } from '@/services/vocabulary/sources.js';
import type { ColumnId, Place } from '@/services/vocabulary/types.js';

export type PlaceValue = { readonly level: StainingLevel } | { readonly value: number };

export const columnsOfPlace = ({ columns }: Place): readonly ColumnId[] => [
  ...new Set(columns.map(({ column }) => column)),
];

/** Position of a level among all levels, lowest first. */
export const orderOf = (level: StainingLevel): number => STAINING_LEVELS.indexOf(level);

/**
 * What a place's values are compared and sorted by: the number itself, or a level's
 * position. A group of tissues has the highest of its measured members. Undefined
 * when HPA measured none of them, which is never a zero.
 */
export function measureAt(row: SearchRow, { columns, source }: Place): number | undefined {
  let highest: number | undefined;
  for (const { header } of columns) {
    const cell = row.read(header);
    const measured = source === 'tissue_protein_ihc' ? readOrder(textOf(cell)) : numberOf(cell);
    if (measured !== undefined && (highest === undefined || measured > highest)) highest = measured;
  }
  return highest;
}

function readOrder(text: string | undefined): number | undefined {
  const level = text === undefined ? undefined : readLevel(text);
  return level && orderOf(level);
}

/** A result of {@link measureAt} as the place's source gives it. */
export function toPlaceValue({ source }: Place, measured: number): PlaceValue {
  if (source !== 'tissue_protein_ihc') return { value: measured };
  const level = STAINING_LEVELS[measured];
  if (!level) throw new Error(`There is no staining level ${measured}.`);
  return { level };
}

/** A result of {@link measureAt} in a sentence. */
export function describeMeasured(place: Place, measured: number): string {
  const found = toPlaceValue(place, measured);
  return 'level' in found
    ? found.level.replace('_', ' ')
    : `${found.value} ${SOURCES[place.source].unit}`;
}
