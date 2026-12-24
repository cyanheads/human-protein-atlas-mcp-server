/**
 * @fileoverview Core selection, expression fetch, sorting, and paging logic for
 * `hpa_find_cell_lines`.
 * @module services/cell-lines/find-cell-lines
 */

import { validationError } from '@cyanheads/mcp-ts-core/errors';
import { numberOf } from '@/services/atlas/column-values.js';
import { readGenes } from '@/services/atlas/search-api.js';
import type { CellLineEntry, CellLineTcgaComparison } from '@/services/index/types.js';
import type { GeneEntry, RequestScope, ResolvedGene } from '@/services/vocabulary/types.js';
import { everyOne } from '@/utils/word-lists.js';
import type { CellLineGroup } from './group-resolver.js';
import { resolveTcgaStudy, type TcgaStudy, tcgaStudyName } from './tcga-studies.js';

export const CELL_LINE_SORTS = ['rank', 'expression', 'name'] as const;
export type CellLineSort = (typeof CELL_LINE_SORTS)[number];

/** Exact multi-TCGA tie-break defaults for Kidney, Lung, Colorectal, and Brain cancer. */
const PREFERRED_TIE_BREAK: ReadonlySet<string> = new Set(['KIRC', 'LUAD', 'COAD', 'GBM']);

export interface ComparisonSelection {
  /** All TCGA cohorts covering at least one line in the group, in display order. */
  readonly available: readonly TcgaStudy[];
  /** Active TCGA cohort used for rank sorting; undefined for uncompared groups. */
  readonly comparedTo?: TcgaStudy;
  /** Number of lines in the group with a comparison for each TCGA code. */
  readonly counts: ReadonlyMap<string, number>;
}

/**
 * Resolves `compare_to` against the TCGA cohorts present for the group's cell lines,
 * or picks the default cohort (strict majority first, then KIRC/LUAD/COAD/GBM tie-break).
 *
 * @throws {McpError} `invalid_compare_to` when `requested` is unknown or does not apply to this group.
 */
export function selectComparison(
  groupName: string,
  lines: readonly CellLineEntry[],
  comparisonsByLine: ReadonlyMap<string, readonly CellLineTcgaComparison[]>,
  requested?: string,
): ComparisonSelection {
  const counts = new Map<string, number>();
  for (const { cellLine } of lines) {
    for (const { tcgaCode } of comparisonsByLine.get(cellLine) ?? []) {
      counts.set(tcgaCode, (counts.get(tcgaCode) ?? 0) + 1);
    }
  }

  const orderedCodes = [...counts.keys()].sort((a, b) => {
    const countDiff = (counts.get(b) ?? 0) - (counts.get(a) ?? 0);
    if (countDiff !== 0) return countDiff;
    const prefDiff = Number(PREFERRED_TIE_BREAK.has(b)) - Number(PREFERRED_TIE_BREAK.has(a));
    if (prefDiff !== 0) return prefDiff;
    return a.localeCompare(b, 'en');
  });

  const available: TcgaStudy[] = orderedCodes.map((code) => ({
    code,
    name: tcgaStudyName(code),
  }));

  if (requested !== undefined) {
    if (available.length === 0) {
      throw validationError(
        `"${requested}" does not apply to ${groupName}: HPA publishes no TCGA tumor comparisons for ${groupName}. Omit compare_to to list its cell lines.`,
        {
          reason: 'invalid_compare_to',
          field: 'compare_to',
          value: requested,
          cancer: groupName,
          available: [],
        },
      );
    }
    const candidateCode = resolveTcgaStudy(requested)?.code ?? requested.trim().toUpperCase();
    const matchedCode = counts.has(candidateCode) ? candidateCode : undefined;
    if (!matchedCode) {
      const list = available.map(({ code, name }) => `${code} (${name})`).join(', ');
      throw validationError(
        `"${requested}" does not apply to ${groupName}. Available TCGA comparisons for ${groupName}: ${list}.`,
        {
          reason: 'invalid_compare_to',
          field: 'compare_to',
          value: requested,
          cancer: groupName,
          available: orderedCodes,
        },
        { literals: orderedCodes },
      );
    }
    return {
      available,
      comparedTo: { code: matchedCode, name: tcgaStudyName(matchedCode) },
      counts,
    };
  }

  return {
    available,
    ...(available[0] && { comparedTo: available[0] }),
    counts,
  };
}

export interface GroupExpressionResult {
  /** Ensembl IDs missing from HPA's search response (e.g. after a release change). */
  readonly dropped: ReadonlySet<string>;
  /** Measured nTPM per gene (by Ensembl ID), keyed by cell line name. Unmeasured values are omitted. */
  readonly valuesByGene: ReadonlyMap<string, ReadonlyMap<string, number>>;
}

/**
 * Fetches `cell_RNA_<group>` expression for up to 10 resolved genes in one HPA search request.
 * Issues zero requests when `resolved` is empty.
 */
export async function readGroupExpression(
  scope: RequestScope,
  group: CellLineGroup,
  resolved: readonly ResolvedGene[],
): Promise<GroupExpressionResult> {
  if (resolved.length === 0) {
    return { dropped: new Set(), valuesByGene: new Map() };
  }

  const ensemblIds = resolved.map(({ gene }) => gene.ensemblId);
  const rows = await readGenes(scope, ensemblIds, [group.column]);
  const dropped = new Set<string>();
  const valuesByGene = new Map<string, ReadonlyMap<string, number>>();

  for (const id of ensemblIds) {
    const row = rows.get(id);
    if (!row) {
      dropped.add(id);
      continue;
    }
    const lineValues = new Map<string, number>();
    for (const { header, name } of group.columns) {
      const value = numberOf(row.read(header));
      if (value !== undefined) lineValues.set(name, value);
    }
    valuesByGene.set(id, lineValues);
  }

  return { dropped, valuesByGene };
}

export interface RankedCellLine {
  readonly comparisons: readonly CellLineTcgaComparison[];
  readonly entry: CellLineEntry;
  /** Present when at least one gene was resolved; holds only measured genes for this line. */
  readonly expression?: readonly { readonly gene: GeneEntry; readonly ntpm: number }[];
}

export interface RankedResult {
  readonly effectiveSort: CellLineSort;
  readonly lines: readonly RankedCellLine[];
  readonly notices: readonly string[];
  readonly sortedBy: string;
}

const compareByName = (a: CellLineEntry, b: CellLineEntry): number =>
  a.cellLine.localeCompare(b.cellLine, 'en', { sensitivity: 'base' }) ||
  a.cellLine.localeCompare(b.cellLine, 'en');

function compareByRank(a: RankedCellLine, b: RankedCellLine, activeCode: string): number {
  const compA = a.comparisons.find((comp) => comp.tcgaCode === activeCode);
  const compB = b.comparisons.find((comp) => comp.tcgaCode === activeCode);
  if (compA && compB) {
    return (
      compA.rank - compB.rank ||
      compB.enrichmentScore - compA.enrichmentScore ||
      compB.correlation - compA.correlation ||
      compareByName(a.entry, b.entry)
    );
  }
  if (compA) return -1;
  if (compB) return 1;
  return compareByName(a.entry, b.entry);
}

/** Combines metadata, TCGA comparisons, and optional expression, then sorts deterministically. */
export function rankCellLines(options: {
  readonly comparisonsByLine: ReadonlyMap<string, readonly CellLineTcgaComparison[]>;
  readonly groupName: string;
  readonly lines: readonly CellLineEntry[];
  readonly requestedCompareTo?: string;
  readonly requestedSort?: CellLineSort;
  readonly resolvedGenes: readonly ResolvedGene[];
  readonly selection: ComparisonSelection;
  readonly valuesByGene: ReadonlyMap<string, ReadonlyMap<string, number>>;
}): RankedResult {
  const {
    comparisonsByLine,
    groupName,
    lines,
    requestedCompareTo,
    requestedSort,
    resolvedGenes,
    selection,
    valuesByGene,
  } = options;
  const { available, comparedTo } = selection;
  const notices: string[] = [];
  const firstGene = resolvedGenes[0]?.gene;
  const hasGenes = resolvedGenes.length > 0;

  let effectiveSort: CellLineSort;
  if (comparedTo === undefined) {
    notices.push(`HPA publishes no TCGA tumor comparisons for ${groupName}.`);
    if (requestedSort === 'expression' && !hasGenes) {
      notices.push('sort "expression" needs a resolved gene; sorted by cell line name instead.');
      effectiveSort = 'name';
    } else if (hasGenes && requestedSort !== 'name') {
      effectiveSort = 'expression';
      if (requestedSort === 'rank' && firstGene) {
        notices.push(`Sorted by expression of ${firstGene.symbol} instead.`);
      }
    } else {
      effectiveSort = 'name';
      if (requestedSort === 'rank') {
        notices.push('Sorted by cell line name instead.');
      }
    }
  } else {
    if (requestedSort === 'expression') {
      if (hasGenes) {
        effectiveSort = 'expression';
      } else {
        notices.push(
          `sort "expression" needs a resolved gene; sorted by ${comparedTo.code} rank instead.`,
        );
        effectiveSort = 'rank';
      }
    } else if (requestedSort === 'name') {
      effectiveSort = 'name';
    } else {
      effectiveSort = 'rank';
    }
    if (effectiveSort === 'rank' && requestedCompareTo === undefined && available.length > 1) {
      const codes = everyOne.format(available.map(({ code }) => code));
      notices.push(
        `${groupName} has TCGA comparisons for ${codes}; ranked by ${comparedTo.code} (${comparedTo.name}). Pass compare_to to pick another.`,
      );
    }
  }

  const combined: RankedCellLine[] = lines.map((entry) => {
    const comparisons = comparisonsByLine.get(entry.cellLine) ?? [];
    if (!hasGenes) return { entry, comparisons };
    const expression = resolvedGenes.flatMap(({ gene }) => {
      const ntpm = valuesByGene.get(gene.ensemblId)?.get(entry.cellLine);
      return ntpm !== undefined ? [{ gene, ntpm }] : [];
    });
    return { entry, comparisons, expression };
  });

  if (effectiveSort === 'rank' && comparedTo) {
    combined.sort((a, b) => compareByRank(a, b, comparedTo.code));
    const unranked = combined.filter(
      ({ comparisons }) => !comparisons.some((comp) => comp.tcgaCode === comparedTo.code),
    );
    if (unranked.length === 1 && unranked[0]) {
      notices.push(
        `1 line in ${groupName} (${unranked[0].entry.cellLine}) has no ${comparedTo.code} comparison and sorts last.`,
      );
    } else if (unranked.length > 1 && unranked.length < combined.length) {
      notices.push(
        `${unranked.length.toLocaleString('en-US')} of ${combined.length.toLocaleString('en-US')} lines in ${groupName} have no ${comparedTo.code} comparison and sort last.`,
      );
    }
  } else if (effectiveSort === 'expression' && firstGene) {
    const firstValues = valuesByGene.get(firstGene.ensemblId);
    combined.sort((a, b) => {
      const valA = firstValues?.get(a.entry.cellLine);
      const valB = firstValues?.get(b.entry.cellLine);
      if (valA !== undefined && valB !== undefined) {
        if (valA !== valB) return valB - valA;
      } else if (valA !== undefined) {
        return -1;
      } else if (valB !== undefined) {
        return 1;
      }
      return comparedTo ? compareByRank(a, b, comparedTo.code) : compareByName(a.entry, b.entry);
    });
  } else {
    combined.sort((a, b) => compareByName(a.entry, b.entry));
  }

  const sortedBy =
    effectiveSort === 'rank' && comparedTo
      ? `${comparedTo.code} tumor-similarity rank, closest first (ties: enrichment score, correlation, line name; uncompared last)`
      : effectiveSort === 'expression' && firstGene
        ? `expression of ${firstGene.symbol} (nTPM), highest first, unmeasured last`
        : 'cell line name, A to Z';

  return { effectiveSort, lines: combined, notices, sortedBy };
}
