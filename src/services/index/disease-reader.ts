/**
 * @fileoverview Queries over the plasma disease profiles. Every value from
 * outside is a bound parameter; the SQL is put together from fixed parts only.
 * @module services/index/disease-reader
 */

import type { SqlValue } from '@cyanheads/mcp-ts-core/mirror';
import { controlNumber, platformNumber } from './file-loaders.js';
import type { FileMeta } from './index-file.js';
import type { ReadHandle, ReadStatement } from './sqlite.js';
import {
  DISEASE_CONTROLS,
  type DiseaseControl,
  type DiseaseQuery,
  type DiseaseReader,
  type DiseaseRow,
  type DiseaseSubject,
  PLASMA_PLATFORMS,
  type PlasmaPlatform,
} from './types.js';

/** A part of a WHERE clause with the values it binds, in order. */
interface Condition {
  readonly sql: string;
  readonly values: readonly SqlValue[];
}

interface StoredRow {
  readonly binder: string;
  readonly class: string;
  readonly control: number;
  readonly disease: string;
  readonly ensembl_id: string;
  readonly importance: number | null;
  readonly log2fc: number;
  readonly p: number;
  readonly p_text: string;
  readonly platform: number;
  readonly seeds: number | null;
}

const ALL_CHANGES = 'change c JOIN assay a ON a.id = c.assay';
const WITH_DISEASE = `${ALL_CHANGES} JOIN disease d ON d.id = c.disease`;
const ROW_COLUMNS =
  'd.name AS disease, d.class, c.control, a.platform, a.ensembl_id, a.binder, c.log2fc, c.p, c.p_text, c.seeds, c.importance';

/** What is left to tell rows apart, so that a page never repeats or skips one. */
const LAST_TIES = 'a.binder, a.ensembl_id, d.name';

export function createDiseaseReader(db: ReadHandle, meta: FileMeta): DiseaseReader {
  /** By their SQL, of which there is one for each combination of filters. */
  const statements = new Map<string, ReadStatement<unknown>>();

  const query = <TRow>(
    columns: string,
    from: string,
    conditions: readonly Condition[],
    rest: string,
    ...values: SqlValue[]
  ): TRow[] => {
    const where = ['1', ...conditions.map((condition) => condition.sql)].join(' AND ');
    const sql = `SELECT ${columns} FROM ${from} WHERE ${where} ${rest}`;
    let statement = statements.get(sql);
    if (!statement) {
      statement = db.prepare(sql);
      statements.set(sql, statement);
    }
    const bound = [...conditions.flatMap((condition) => condition.values), ...values];
    return statement.all(...bound) as TRow[];
  };

  /** Counts and names over the rows that meet every condition. */
  const summarize = <TRow>(columns: string, conditions: readonly Condition[], rest = '') =>
    query<TRow>(columns, ALL_CHANGES, conditions, rest);

  const readRows = (
    conditions: readonly Condition[],
    order: string,
    limit: number,
    offset: number,
  ): DiseaseRow[] =>
    query<StoredRow>(
      ROW_COLUMNS,
      WITH_DISEASE,
      conditions,
      `ORDER BY ${order}, ${LAST_TIES} LIMIT ? OFFSET ?`,
      limit,
      offset,
    ).map(toRow);

  return {
    diseases: meta.diseases ?? [],

    hasControl: (subject, control) =>
      summarize('1', [...about(subject), under(control)], 'LIMIT 1').length > 0,

    search(request) {
      const conditions = [...about(request), under(request.control), ...passing(request)];
      const groups = summarize<{ platform: number; total: number }>(
        'a.platform, count(*) AS total',
        conditions,
        'GROUP BY a.platform ORDER BY a.platform',
      ).map(({ platform, total }) => ({ platform: platformAt(platform), total }));
      return {
        groups,
        rows: readRows(
          conditions,
          'a.platform, abs(c.log2fc) DESC, c.p',
          request.limit,
          request.offset,
        ),
        total: groups.reduce((sum, group) => sum + group.total, 0),
      };
    },

    coverage(subject, control) {
      const measured = [...about(subject), under(control)];
      const comparisons = summarize<{ control: number; platform: number; rows: number }>(
        'c.control, a.platform, count(*) AS rows',
        about(subject),
        'GROUP BY c.control, a.platform ORDER BY c.control, a.platform',
      );
      const [closest] = readRows(measured, 'c.p, abs(c.log2fc) DESC, a.platform', 1, 0);
      const [count] = summarize<{ diseases: number }>(
        'count(DISTINCT c.disease) AS diseases',
        measured,
      );
      const withRows = new Set(
        subject.ensemblIds &&
          summarize<{ ensembl_id: string }>('DISTINCT a.ensembl_id', measured).map(
            (row) => row.ensembl_id,
          ),
      );
      return {
        ...(closest && { closest }),
        comparisons: comparisons.map((row) => ({
          control: controlAt(row.control),
          platform: platformAt(row.platform),
          rows: row.rows,
        })),
        diseases: count?.diseases ?? 0,
        genesWithoutRows: [...new Set(subject.ensemblIds)].filter((id) => !withRows.has(id)),
      };
    },
  };
}

// ── Conditions ──────────────────────────────────────────────────────────

/** An empty gene list matches nothing: it is a list that resolved to no gene, not a missing filter. */
function about({ disease, ensemblIds, platform }: DiseaseSubject): Condition[] {
  const conditions: Condition[] = [];
  if (disease !== undefined) {
    conditions.push({
      sql: 'c.disease = (SELECT id FROM disease WHERE name = ?)',
      values: [disease],
    });
  }
  if (ensemblIds !== undefined) {
    // One parameter for any number of genes.
    conditions.push({
      sql: 'c.assay IN (SELECT id FROM assay WHERE ensembl_id IN (SELECT value FROM json_each(?)))',
      values: [JSON.stringify(ensemblIds)],
    });
  }
  if (platform !== undefined) {
    conditions.push({ sql: 'a.platform = ?', values: [platformNumber(platform)] });
  }
  return conditions;
}

const under = (control: DiseaseControl): Condition => ({
  sql: 'c.control = ?',
  values: [controlNumber(control)],
});

function passing({ direction, maxAdjustedP }: DiseaseQuery): Condition[] {
  const significant: Condition = { sql: 'c.p <= ?', values: [maxAdjustedP] };
  if (direction === 'any') return [significant];
  return [significant, { sql: direction === 'up' ? 'c.log2fc > 0' : 'c.log2fc < 0', values: [] }];
}

// ── Rows ────────────────────────────────────────────────────────────────

/** The loader stores places in these tuples and nothing else. */
const controlAt = (place: number) => DISEASE_CONTROLS[place] as DiseaseControl;
const platformAt = (place: number) => PLASMA_PLATFORMS[place] as PlasmaPlatform;

const toRow = (row: StoredRow): DiseaseRow => ({
  disease: row.disease,
  diseaseClass: row.class,
  control: controlAt(row.control),
  platform: platformAt(row.platform),
  ensemblId: row.ensembl_id,
  assayId: row.binder,
  log2FoldChange: row.log2fc,
  adjustedP: row.p,
  adjustedPText: row.p_text,
  ...(row.importance !== null && { modelImportance: row.importance }),
  ...(row.seeds !== null && { modelSelectedIn: row.seeds }),
});
