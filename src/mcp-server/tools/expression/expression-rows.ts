/**
 * @fileoverview Turns what a source holds into one block of the answer: the page of
 * values and the focus of each gene.
 * @module mcp-server/tools/expression/expression-rows
 */

import { comparability } from '@/mcp-server/shared/caveats.js';
import { type NamedValue, standingOf } from '@/services/expression/ranking.js';
import type { FocusName } from '@/services/expression/reading-plan.js';
import {
  countAsStrongElsewhere,
  type StainingEntry,
  selectStaining,
} from '@/services/expression/staining.js';
import { SOURCES } from '@/services/vocabulary/sources.js';
import type { GeneEntry } from '@/services/vocabulary/types.js';
import { given } from '@/utils/given.js';
import type { FocusRow, GeneValues, SourceBlock } from './expression-output.js';
import type { GeneReading, SourceReading } from './read-expression.js';

/** What a page shows of every ranked list. */
export interface Page {
  readonly limit: number;
  readonly offset: number;
}

export function describeSource(
  reading: SourceReading,
  genes: readonly GeneEntry[],
  focus: readonly FocusName[] | undefined,
  page: Page,
): SourceBlock {
  const { source, namesTotal } = reading;
  const { detectionCutoff, unit } = SOURCES[source];
  return {
    source,
    unit,
    names_total: namesTotal,
    ...given({ detection_cutoff: detectionCutoff }),
    comparability: comparability(source),
    genes: genes.flatMap(({ ensemblId, symbol }) => {
      const gene = reading.genes.get(ensemblId);
      if (!gene) return [];
      const identity = { symbol, ensembl_id: ensemblId };
      return gene.kind === 'staining'
        ? { ...identity, ...describeStaining(gene, focus, page) }
        : { ...identity, ...describeValues(gene, detectionCutoff, focus, page) };
    }),
  };
}

export const listLength = (gene: GeneReading): number =>
  gene.kind === 'staining' ? gene.entries.length : gene.values.length;

type Described = Omit<GeneValues, 'ensembl_id' | 'symbol'>;

const pageOf = <T>(list: readonly T[], { limit, offset }: Page): T[] =>
  list.slice(offset, offset + limit);

function describeValues(
  { classification, values }: Extract<GeneReading, { kind: 'values' }>,
  detectionCutoff: number | undefined,
  focus: readonly FocusName[] | undefined,
  page: Page,
): Described {
  const elevatedIn = classification?.elevatedIn.map(({ name }) => name) ?? [];
  return {
    ...given({
      class: classification?.class,
      distribution: classification?.distribution,
      specificity_score: classification?.score,
      tau: classification?.tau,
    }),
    ...(elevatedIn.length > 0 && { elevated_in: elevatedIn }),
    measured_in: values.length,
    ...(detectionCutoff !== undefined && {
      detected_in: values.filter(({ value }) => value >= detectionCutoff).length,
    }),
    values: pageOf(values, page),
    ...(focus && { focus: focus.map((name) => rankFocus(values, name)) }),
  };
}

/** @param values Highest first, so the first member of a group has the group's value. */
function rankFocus(values: readonly NamedValue[], focus: FocusName): FocusRow {
  const names = focus.kind === 'group' ? focus.members : [focus.value];
  const own = values.find((entry) => names.includes(entry.name));
  if (!own) return { name: focus.value, measured: false };
  const standing = standingOf(values, own.value, names);
  return {
    name: focus.value,
    measured: true,
    value: own.value,
    ...(focus.kind === 'group' && { highest_member: own.name }),
    ...given({
      rank: standing?.rank,
      next_name: standing?.nextName,
      next_value: standing?.nextValue,
      fold_over_next: standing?.foldOverNext,
    }),
  };
}

function describeStaining(
  { entries, reliability }: Extract<GeneReading, { kind: 'staining' }>,
  focus: readonly FocusName[] | undefined,
  page: Page,
): Described {
  return {
    ...given({ reliability }),
    measured_in: entries.length,
    staining: pageOf(entries, page).map((entry) => ({
      tissue: entry.tissue,
      ...describeReading(entry),
    })),
    ...(focus && {
      focus: selectStaining(entries, focus).map(({ name, entry }) =>
        entry
          ? {
              name,
              measured: true,
              ...describeReading(entry),
              ...given({ as_strong_elsewhere: countAsStrongElsewhere(entries, entry) }),
            }
          : { name, measured: false },
      ),
    }),
  };
}

const describeReading = ({ cellType, level, note, sample, structure }: StainingEntry) => ({
  cell_type: cellType,
  ...given({ structure, sample, level, note }),
});
