/**
 * @fileoverview A gene's antibody staining, entry by entry. Levels are read by eye
 * and only ordered, so nothing here turns one into a number.
 * @module services/expression/staining
 */

import { textOf } from '@/services/atlas/column-values.js';
import { given } from '@/services/atlas/record-xml.js';
import type { SearchRow } from '@/services/atlas/types.js';
import { STAINING_LEVELS, type StainingLevel } from '@/services/vocabulary/sources.js';
import type { ValueColumn } from '@/services/vocabulary/types.js';
import { compareNames } from './ranking.js';
import type { FocusName } from './reading-plan.js';

/** One cell type of one tissue that was assessed. */
export interface StainingEntry {
  readonly cellType: string;
  readonly level?: StainingLevel;
  /** What HPA wrote where it isn't a level, such as ascending under Gradient. */
  readonly note?: string;
  readonly sample?: 1 | 2;
  readonly structure?: string;
  readonly tissue: string;
}

const strengthOf = ({ level }: StainingEntry): number =>
  level ? STAINING_LEVELS.indexOf(level) : -1;

/** `not detected` as `not_detected`. Undefined for text that isn't a level. */
export const readLevel = (text: string): StainingLevel | undefined => {
  const level = text.toLowerCase().replaceAll(' ', '_');
  return STAINING_LEVELS.find((known) => known === level);
};

/** Assessed entries, strongest first, ties by tissue, cell type, and sample. Notes come last. */
export function readStaining(row: SearchRow, columns: readonly ValueColumn[]): StainingEntry[] {
  return columns
    .flatMap(({ header, name, cellType, sample, structure }) => {
      const text = textOf(row.read(header));
      if (text === undefined || cellType === undefined) return [];
      const level = readLevel(text);
      const entry: StainingEntry = {
        tissue: name,
        cellType,
        ...given({ structure, sample }),
        ...(level ? { level } : { note: text }),
      };
      return entry;
    })
    .sort(
      (one, other) =>
        strengthOf(other) - strengthOf(one) ||
        compareNames(one.tissue, other.tissue) ||
        compareNames(one.cellType, other.cellType) ||
        (one.sample ?? 0) - (other.sample ?? 0) ||
        compareNames(one.structure ?? '', other.structure ?? ''),
    );
}

/**
 * The entries under the focus names, each once: a tissue selects all its cell
 * types, a cell type every tissue it was assessed in. A name without an assessed
 * entry comes back alone.
 */
export function selectStaining(
  entries: readonly StainingEntry[],
  focus: readonly FocusName[],
): { entry?: StainingEntry; name: string }[] {
  const shown = new Set<StainingEntry>();
  return focus.flatMap(({ kind, value }) => {
    const selected = entries.filter(
      ({ tissue, cellType }) => (kind === 'name' ? tissue : cellType) === value,
    );
    if (selected.length === 0) return [{ name: value }];
    const added = selected.filter((entry) => !shown.has(entry));
    for (const entry of added) shown.add(entry);
    return added.map((entry) => ({ name: entry.tissue, entry }));
  });
}

/**
 * How many entries in other tissues are stained at least as strongly. Undefined
 * for an entry without staining, which has no strength to match.
 */
export function countAsStrongElsewhere(
  entries: readonly StainingEntry[],
  entry: StainingEntry,
): number | undefined {
  if (!entry.level || entry.level === 'not_detected') return;
  const strength = strengthOf(entry);
  return entries.filter((other) => other.tissue !== entry.tissue && strengthOf(other) >= strength)
    .length;
}
