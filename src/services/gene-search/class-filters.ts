/**
 * @fileoverview What the `elevated_in` filters of a search look at: which class list,
 * and which place has a value for it.
 * @module services/gene-search/class-filters
 */

import { CLASS_FIELDS, type ClassSource } from '@/services/vocabulary/sources.js';
import type { ClassLevel, Clause, SearchFilters } from '@/services/vocabulary/types.js';

/** A source's class list, or the one HPA set among its neurons alone. */
export interface ClassList {
  readonly amongNeurons: boolean;
  readonly source: ClassSource;
}

export interface ClassFilter extends ClassList {
  /** Has no place where the source has classes and no values. */
  readonly clause: Clause;
  readonly level: ClassLevel;
}

/** @param clauses From `buildClauses` for these filters, whose order it keeps. */
export function readClassFilters(
  clauses: readonly Clause[],
  { elevatedIn = [] }: SearchFilters,
): ClassFilter[] {
  return clauses
    .filter(({ filter }) => filter === 'elevated_in')
    .flatMap((clause, index) => {
      const asked = elevatedIn[index];
      if (!asked) return [];
      const { level, source } = asked;
      const neurons = CLASS_FIELDS[source].neurons?.field;
      const amongNeurons = neurons !== undefined && clause.text.startsWith(`${neurons}:`);
      return { amongNeurons, clause, level, source };
    });
}
