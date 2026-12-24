/**
 * @fileoverview A gene's specificity class in one source: which columns to ask for,
 * and what a search row says in them.
 * @module mcp-server/shared/gene-classes
 */

import { namedNumbersOf, numberOf, textOf } from '@/services/atlas/column-values.js';
import { given } from '@/services/atlas/record-xml.js';
import type { SearchRow } from '@/services/atlas/types.js';
import {
  type ClassSource,
  classColumnsOf,
  type Source,
  TAU_COLUMN,
} from '@/services/vocabulary/sources.js';
import type { ColumnId } from '@/services/vocabulary/types.js';

export interface GeneClass {
  /** Such as Tissue enriched. */
  readonly class?: string;
  /** Such as Detected in many. */
  readonly distribution?: string;
  /** The names of the class list the gene is elevated in, in HPA's order. */
  readonly elevatedIn: readonly { name: string; value?: number }[];
  /** Only enriched and group enriched genes have one. */
  readonly score?: number;
  /** Absent where HPA has none, and where the gene isn't detected. */
  readonly tau?: number;
}

const TAU: Readonly<Partial<Record<Source, ColumnId>>> = TAU_COLUMN;

/**
 * What follows some names in the column of elevated names, and in no name that is
 * shown elsewhere: the dataset of a cancer, the sample number of a tissue.
 */
const NAME_ENDINGS: Readonly<Partial<Record<ClassSource, RegExp>>> = {
  cancer_rna: / \(TCGA\)$/,
  tissue_rna: / 1$/,
};

/** Tau is over every name of a source, so a class among neurons alone has none. */
const tauColumn = (source: ClassSource, amongNeurons: boolean): ColumnId | undefined =>
  amongNeurons ? undefined : TAU[source];

/** @param amongNeurons Brain cell types only: the class set among neurons alone. */
export const classColumns = (source: ClassSource, amongNeurons = false): ColumnId[] => {
  const { class: name, distribution, score, elevated } = classColumnsOf(source, amongNeurons);
  const tau = tauColumn(source, amongNeurons);
  return [name, distribution, score, elevated, ...(tau ? [tau] : [])];
};

/** @param row Has the columns of {@link classColumns} for the same two arguments. */
export function readClass(row: SearchRow, source: ClassSource, amongNeurons = false): GeneClass {
  const columns = classColumnsOf(source, amongNeurons);
  const tau = tauColumn(source, amongNeurons);
  const ending = NAME_ENDINGS[source];
  return {
    elevatedIn: namedNumbersOf(row.get(columns.elevated)).map((entry) =>
      ending ? { ...entry, name: entry.name.replace(ending, '') } : entry,
    ),
    ...given({
      class: textOf(row.get(columns.class)),
      distribution: textOf(row.get(columns.distribution)),
      score: numberOf(row.get(columns.score)),
      tau: tau === undefined ? undefined : numberOf(row.get(tau)),
    }),
  };
}
