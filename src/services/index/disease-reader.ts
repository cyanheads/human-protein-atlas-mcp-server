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
  type DiseaseGroup,
  type DiseaseQuery,
  type DiseaseReader,
  type DiseaseRow,
  type DiseaseSort,
  type DiseaseSubject,
  type MinPlatforms,
  type MultiPlatformPage,
  type MultiPlatformQuery,
  OLINK_PANELS,
  type OlinkPanel,
  PLASMA_PLATFORMS,
  PLASMA_TECHNOLOGIES,
  type PlasmaPlatform,
  type PlasmaTechnology,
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

/**
 * Ranks Olink panels from `assay.binder` without changing the v1 SQLite schema:
 * Explore 1536 (`OID2…`), Explore HT (`OID4…`), then any other Olink prefix or SomaScan.
 */
const PANEL_ORDER =
  "CASE WHEN a.binder GLOB 'OID2*' THEN 0 WHEN a.binder GLOB 'OID4*' THEN 1 ELSE 2 END";

const SORT_ORDER: Readonly<Record<DiseaseSort, string>> = {
  fold_change: 'abs(c.log2fc) DESC, c.p ASC',
  adjusted_p: 'c.p ASC, abs(c.log2fc) DESC',
  importance: 'c.importance DESC, c.seeds DESC, abs(c.log2fc) DESC, c.p ASC',
};

/**
 * Classifies an assay into HPA's three cross-platform technologies without changing the v1 schema:
 * 0 = Olink Explore 1536 (`OID2*`), 1 = Olink Explore HT (`OID4*`), 2 = SomaScan (`seq.*`).
 * Other Olink prefixes are excluded from cross-platform agreement.
 */
const TECHNOLOGY_INDEX =
  "CASE WHEN a.platform = 0 AND a.binder GLOB 'OID2*' THEN 0 WHEN a.platform = 0 AND a.binder GLOB 'OID4*' THEN 1 WHEN a.platform = 1 AND a.binder GLOB 'seq.*' THEN 2 END";

const KNOWN_TECHNOLOGY: Condition = {
  sql: "((a.platform = 0 AND (a.binder GLOB 'OID2*' OR a.binder GLOB 'OID4*')) OR (a.platform = 1 AND a.binder GLOB 'seq.*'))",
  values: [],
};

/** HPA's cross-technology agreement cutoffs: strict `p < 0.05` and inclusive `|log2fc| >= 0.5`. */
const MULTI_PLATFORM_MAX_P = 0.05;
const MULTI_PLATFORM_MIN_ABS_LOG2FC = 0.5;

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
      const sort = request.sort ?? 'fold_change';
      const conditions = [...about(request), under(request.control), ...passing(request)];
      const groups = summarize<{ panel_rank: number; platform: number; total: number }>(
        `a.platform, ${PANEL_ORDER} AS panel_rank, count(*) AS total`,
        conditions,
        'GROUP BY a.platform, panel_rank ORDER BY a.platform, panel_rank',
      ).map(({ panel_rank, platform, total }) => {
        const name = platformAt(platform);
        const panel = name === 'olink' ? OLINK_PANELS[panel_rank] : undefined;
        return { platform: name, ...(panel !== undefined && { panel }), total };
      });
      return {
        groups,
        rows: readRows(
          conditions,
          `a.platform, ${PANEL_ORDER}, ${SORT_ORDER[sort]}`,
          request.limit,
          request.offset,
        ),
        total: groups.reduce((sum, group) => sum + group.total, 0),
      };
    },

    searchByPlatforms(request: MultiPlatformQuery): MultiPlatformPage {
      const profiledTechnologies = summarize<{ tech: number }>(
        `DISTINCT ${TECHNOLOGY_INDEX} AS tech`,
        [...about({ disease: request.disease }), under('all_other'), KNOWN_TECHNOLOGY],
        'ORDER BY tech',
      ).map(({ tech }) => PLASMA_TECHNOLOGIES[tech] as PlasmaTechnology);

      if (profiledTechnologies.length < request.minPlatforms || request.ensemblIds?.length === 0) {
        return {
          groups: [],
          profiledTechnologies,
          proteinsReturned: 0,
          rows: [],
          total: 0,
        };
      }

      const candidates = query<StoredRow & { readonly tech: number }>(
        `${ROW_COLUMNS}, ${TECHNOLOGY_INDEX} AS tech`,
        WITH_DISEASE,
        [
          ...about({ disease: request.disease, ensemblIds: request.ensemblIds }),
          under('all_other'),
          KNOWN_TECHNOLOGY,
        ],
        'ORDER BY a.ensembl_id ASC, tech ASC, c.p ASC, abs(c.log2fc) DESC, a.binder ASC',
      );

      // Rows arrive grouped by (ensembl_id, tech) with the representative assay first in each bucket.
      const representatives = new Map<string, { tech: number; row: DiseaseRow }[]>();
      let lastKey = '';
      for (const stored of candidates) {
        const key = `${stored.ensembl_id}\0${stored.tech}`;
        if (key === lastKey) continue;
        lastKey = key;
        let list = representatives.get(stored.ensembl_id);
        if (!list) {
          list = [];
          representatives.set(stored.ensembl_id, list);
        }
        list.push({ tech: stored.tech, row: toRow(stored) });
      }

      const kept: {
        readonly ensemblId: string;
        readonly maxAbsLog2Fc: number;
        readonly minAdjustedP: number;
        readonly platformsAgreeing: MinPlatforms;
        readonly rows: readonly DiseaseRow[];
        readonly techs: readonly number[];
      }[] = [];

      for (const [ensemblId, reps] of representatives) {
        const up: DiseaseRow[] = [];
        const down: DiseaseRow[] = [];
        for (const { row } of reps) {
          if (
            row.adjustedP < MULTI_PLATFORM_MAX_P &&
            Math.abs(row.log2FoldChange) >= MULTI_PLATFORM_MIN_ABS_LOG2FC
          ) {
            if (row.log2FoldChange > 0) up.push(row);
            else if (row.log2FoldChange < 0) down.push(row);
          }
        }
        const agreeing =
          request.direction === 'up'
            ? up
            : request.direction === 'down'
              ? down
              : up.length >= request.minPlatforms
                ? up
                : down;
        if (agreeing.length < request.minPlatforms) continue;

        const platformsAgreeing = agreeing.length as MinPlatforms;
        const maxAbsLog2Fc = Math.max(...agreeing.map((row) => Math.abs(row.log2FoldChange)));
        const minAdjustedP = Math.min(...agreeing.map((row) => row.adjustedP));
        const measured = new Set(
          reps.map(({ tech }) => PLASMA_TECHNOLOGIES[tech] as PlasmaTechnology),
        );
        const notMeasuredOn = profiledTechnologies.filter((tech) => !measured.has(tech));
        const rows: DiseaseRow[] = reps.map(({ row }) => ({
          ...row,
          platformsAgreeing,
          ...(notMeasuredOn.length > 0 && { notMeasuredOn }),
        }));
        kept.push({
          ensemblId,
          maxAbsLog2Fc,
          minAdjustedP,
          platformsAgreeing,
          rows,
          techs: reps.map(({ tech }) => tech),
        });
      }

      kept.sort(
        (a, b) =>
          b.platformsAgreeing - a.platformsAgreeing ||
          b.maxAbsLog2Fc - a.maxAbsLog2Fc ||
          a.minAdjustedP - b.minAdjustedP ||
          (a.ensemblId < b.ensemblId ? -1 : a.ensemblId > b.ensemblId ? 1 : 0),
      );

      const counts: [number, number, number] = [0, 0, 0];
      for (const protein of kept) {
        for (const tech of protein.techs) {
          if (tech === 0 || tech === 1 || tech === 2) counts[tech] += 1;
        }
      }
      const groups: DiseaseGroup[] = [];
      if (counts[0] > 0)
        groups.push({ platform: 'olink', panel: 'Explore 1536', total: counts[0] });
      if (counts[1] > 0) groups.push({ platform: 'olink', panel: 'Explore HT', total: counts[1] });
      if (counts[2] > 0) groups.push({ platform: 'somascan', total: counts[2] });

      const sliced = kept.slice(request.offset, request.offset + request.limit);
      return {
        groups,
        profiledTechnologies,
        proteinsReturned: sliced.length,
        rows: sliced.flatMap((protein) => protein.rows),
        total: kept.length,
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
      return {
        ...(closest && { closest }),
        comparisons: comparisons.map((row) => ({
          control: controlAt(row.control),
          platform: platformAt(row.platform),
          rows: row.rows,
        })),
        diseases: count?.diseases ?? 0,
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

function passing({ direction, maxAdjustedP, sort }: DiseaseQuery): Condition[] {
  const conditions: Condition[] = [];
  if (maxAdjustedP !== undefined) {
    conditions.push({ sql: 'c.p <= ?', values: [maxAdjustedP] });
  }
  if (sort === 'importance') {
    conditions.push({ sql: 'c.importance IS NOT NULL', values: [] });
  }
  if (direction !== 'any') {
    conditions.push({ sql: direction === 'up' ? 'c.log2fc > 0' : 'c.log2fc < 0', values: [] });
  }
  return conditions;
}

// ── Rows ────────────────────────────────────────────────────────────────

/** The loader stores places in these tuples and nothing else. */
const controlAt = (place: number) => DISEASE_CONTROLS[place] as DiseaseControl;
const platformAt = (place: number) => PLASMA_PLATFORMS[place] as PlasmaPlatform;

/** Olink panel derived from the binder prefix; SomaScan and unknown OID prefixes omit it. */
function panelOf(binder: string): OlinkPanel | undefined {
  if (binder.startsWith('OID2')) return 'Explore 1536';
  if (binder.startsWith('OID4')) return 'Explore HT';
  return undefined;
}

/** HPA model split count by assay prefix: 100 for Explore 1536, 10 for Explore HT and SomaScan. */
function modelRunsOf(binder: string): number | undefined {
  if (binder.startsWith('OID2')) return 100;
  if (binder.startsWith('OID4') || binder.startsWith('seq.')) return 10;
  return undefined;
}

const toRow = (row: StoredRow): DiseaseRow => {
  const panel = panelOf(row.binder);
  const modelRuns = row.seeds !== null ? modelRunsOf(row.binder) : undefined;
  return {
    disease: row.disease,
    diseaseClass: row.class,
    control: controlAt(row.control),
    platform: platformAt(row.platform),
    ...(panel !== undefined && { panel }),
    ensemblId: row.ensembl_id,
    assayId: row.binder,
    log2FoldChange: row.log2fc,
    adjustedP: row.p,
    adjustedPText: row.p_text,
    ...(row.importance !== null && { modelImportance: row.importance }),
    ...(modelRuns !== undefined && { modelRuns }),
    ...(row.seeds !== null && { modelSelectedIn: row.seeds }),
  };
};
