/**
 * @fileoverview What HPA holds on one gene in the cancers asked for: survival, tumor
 * against normal tissue, and tumor staining. A cancer without a result is named, and
 * never read as a result of zero.
 * @module services/cancer/gene-evidence
 */

import { numberOf, textOf } from '@/services/atlas/column-values.js';
import { upstreamChanged } from '@/services/atlas/failures.js';
import type {
  AntibodyRecord,
  CancerStaining,
  ColumnValue,
  PrognosticValue,
  SearchRow,
} from '@/services/atlas/types.js';
import type { CptacChange } from '@/services/index/types.js';
import { survivalColumn } from '@/services/vocabulary/cancers.js';
import type {
  ChangeDirection,
  ColumnId,
  CptacLabel,
  SurvivalSought,
  TcgaLabel,
} from '@/services/vocabulary/types.js';

// ── Survival ────────────────────────────────────────────────────────────

/** One group of patients of one cancer. */
export interface Cohort {
  /** Full TCGA label. */
  readonly cancer: string;
  readonly cohort: 'tcga' | 'validation';
  readonly column: ColumnId;
}

export interface SurvivalResult extends Cohort {
  /** Whether high RNA goes with longer or shorter survival. Prognostic results only. */
  readonly direction?: 'favorable' | 'unfavorable';
  readonly logRankP: number;
  /** As published. */
  readonly logRankPText: string;
  /** Validated when both cohorts agree. Prognostic results only. */
  readonly strength?: 'potential' | 'validated';
  readonly verdict: 'prognostic' | 'unprognostic';
}

export interface Survival {
  readonly notTested: readonly Cohort[];
  readonly results: readonly SurvivalResult[];
}

/** Ten of the cancers have a second cohort beside TCGA. */
export const survivalCohorts = (labels: readonly TcgaLabel[]): Cohort[] =>
  labels.flatMap(({ label, validated }) => [
    { cancer: label, cohort: 'tcga', column: survivalColumn(label, 'TCGA') },
    ...(validated
      ? [
          {
            cancer: label,
            cohort: 'validation' as const,
            column: survivalColumn(label, 'validation'),
          },
        ]
      : []),
  ]);

/**
 * @param row Has the columns of the cohorts. One that HPA didn't send is in neither list.
 * @throws {McpError} `upstream_changed` for a result in another form.
 */
export function readSurvival(row: SearchRow, cohorts: readonly Cohort[]): Survival {
  const results: SurvivalResult[] = [];
  const notTested: Cohort[] = [];
  for (const cohort of cohorts) {
    if (!row.has(cohort.column)) continue;
    const value = row.get(cohort.column);
    if (value === null) notTested.push(cohort);
    else results.push({ ...cohort, ...readResult(value) });
  }
  return { results, notTested };
}

/** The lowest p among the results a filter matches. Undefined for a gene without one. */
export function lowestSurvivalP(
  row: SearchRow,
  { cancers, direction, validatedOnly }: SurvivalSought,
): number | undefined {
  const matched = readSurvival(row, survivalCohorts(cancers)).results.filter(
    (result) =>
      result.verdict === 'prognostic' &&
      (direction === 'any' || result.direction === direction) &&
      (!validatedOnly || result.strength === 'validated'),
  );
  return matched.length > 0 ? Math.min(...matched.map(({ logRankP }) => logRankP)) : undefined;
}

type Result = Omit<SurvivalResult, keyof Cohort>;

function readResult(value: ColumnValue): Result {
  const result = isPrognostic(value) ? describeResult(value) : undefined;
  if (result) return result;
  throw upstreamChanged('The Human Protein Atlas sent a survival result in an unknown form.');
}

/** Undefined when a part is missing or new. A prognostic result says nothing without its direction. */
function describeResult(value: PrognosticValue): Result | undefined {
  const logRankPText = textOf(value.p_val);
  const logRankP = numberOf(value.p_val);
  if (logRankPText === undefined || logRankP === undefined) return;
  const published = { logRankP, logRankPText };
  if (!value.is_prognostic) return { verdict: 'unprognostic', ...published };

  const direction = textOf(value['prognostic type'])?.toLowerCase();
  const strength = textOf(value.prognostic)?.toLowerCase().split(' ')[0];
  if (direction !== 'favorable' && direction !== 'unfavorable') return;
  if (strength !== 'potential' && strength !== 'validated') return;
  return { verdict: 'prognostic', direction, strength, ...published };
}

const isPrognostic = (value: ColumnValue): value is PrognosticValue =>
  typeof value === 'object' &&
  value !== null &&
  'is_prognostic' in value &&
  typeof value.is_prognostic === 'boolean';

// ── Tumor against normal tissue ─────────────────────────────────────────

export interface TumorChange extends Omit<CptacChange, 'cancerFileLabel'> {
  /** Full label. The file abbreviates it. */
  readonly cancer: string;
}

export interface TumorChanges {
  readonly notMeasured: readonly string[];
  readonly results: readonly TumorChange[];
}

export function readTumorChanges(
  changes: readonly CptacChange[],
  labels: readonly CptacLabel[],
): TumorChanges {
  const byLabel = new Map(
    changes.map(({ cancerFileLabel, ...change }) => [cancerFileLabel, change]),
  );
  return {
    results: labels.flatMap(({ file, label }) => {
      const change = byLabel.get(file);
      return change ? { cancer: label, ...change } : [];
    }),
    notMeasured: labels.flatMap(({ file, label }) => (byLabel.has(file) ? [] : label)),
  };
}

/**
 * HPA counts a protein as up or down in a tumor with an adjusted p below this and a log2
 * fold change beyond 0.5. The largest change of a gene HPA finds is always beyond 0.5.
 */
const SIGNIFICANT_P = 0.05;

/**
 * How large the largest change is among the results a filter matches, whichever way it
 * goes. Undefined for a gene without one.
 */
export function largestTumorChange(
  results: readonly TumorChange[],
  direction: ChangeDirection,
): number | undefined {
  const sizes = results
    .filter(
      ({ adjustedP, log2FoldChange }) =>
        adjustedP < SIGNIFICANT_P &&
        (direction === 'any' || log2FoldChange > 0 === (direction === 'up')),
    )
    .map(({ log2FoldChange }) => Math.abs(log2FoldChange));
  return sizes.length > 0 ? Math.max(...sizes) : undefined;
}

// ── Tumor staining ──────────────────────────────────────────────────────

export interface AntibodyStaining {
  readonly antibody: AntibodyRecord;
  readonly results: readonly CancerStaining[];
}

export interface TumorStaining {
  /** The antibody `results` are from. Undefined when no antibody has the same counts. */
  readonly antibody?: AntibodyRecord;
  /** What the gene's other antibodies showed. Undefined when they weren't read. */
  readonly others?: readonly AntibodyStaining[];
  /** The counts HPA publishes for the gene. */
  readonly results: readonly CancerStaining[];
}

/**
 * HPA publishes the counts of one antibody for a gene without naming it. It is the one
 * with the same counts in every cancer.
 *
 * @param published All of the gene's. A cancer it wasn't stained in is left out.
 * @param cancers The ones to keep, in this order.
 * @param antibodies All of the gene's, when its record could be read.
 */
export function readTumorStaining(
  published: readonly CancerStaining[],
  cancers: readonly string[],
  antibodies?: readonly AntibodyRecord[],
): TumorStaining {
  const pick = (staining: readonly CancerStaining[]) =>
    cancers.flatMap((cancer) => staining.find((entry) => entry.cancer === cancer) ?? []);
  const results = pick(published);
  if (!antibodies) return { results };

  const source = antibodies.find(({ tumorStaining }) =>
    published.every((counts) => tumorStaining.some((own) => isSame(own, counts))),
  );
  return {
    results,
    ...(source && { antibody: source }),
    others: antibodies
      .filter((antibody) => antibody !== source)
      .map((antibody) => ({ antibody, results: pick(antibody.tumorStaining) }))
      .filter((other) => other.results.length > 0),
  };
}

const isSame = (one: CancerStaining, other: CancerStaining): boolean =>
  one.cancer === other.cancer &&
  one.high === other.high &&
  one.medium === other.medium &&
  one.low === other.low &&
  one.notDetected === other.notDetected;
