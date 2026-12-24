/**
 * @fileoverview Readers for `rna_cell_lines` and `rna_cell_line_tcga_comparison`.
 * @module services/index/cell-line-reader
 */

import { fold } from '@/services/vocabulary/fold.js';
import type { FileMeta } from './index-file.js';
import type { ReadHandle } from './sqlite.js';
import type {
  CellLineEntry,
  CellLineReader,
  CellLineTcgaComparison,
  CellLineTcgaReader,
} from './types.js';

interface CellLineDbRow {
  readonly cancer_cell_line: number;
  readonly cell_line: string;
  readonly cellosaurus_id: string | null;
  readonly disease_subtype: string | null;
  readonly patient: string | null;
  readonly primary_disease: string;
  readonly primary_or_metastasis: string | null;
  readonly sample_collection_site: string | null;
}

interface TcgaDbRow {
  readonly cell_line: string;
  readonly correlation: number;
  readonly enrichment_score: number;
  readonly rank: number;
  readonly tcga_code: string;
}

/** Opens the `rna_cell_lines` reader for one loaded database handle. */
export function createCellLineReader(db: ReadHandle, meta: FileMeta): CellLineReader {
  const selectByDisease = db.prepare<CellLineDbRow>(
    `SELECT cell_line, cancer_cell_line, primary_disease, disease_subtype,
            primary_or_metastasis, patient, sample_collection_site, cellosaurus_id
     FROM cell_line
     WHERE disease_key = ?
     ORDER BY cell_line`,
  );
  return {
    diseases: meta.names ?? [],
    byDisease: (primaryDisease) =>
      selectByDisease.all(fold(primaryDisease)).map(
        (row): CellLineEntry => ({
          cellLine: row.cell_line,
          cancerCellLine: row.cancer_cell_line === 1,
          primaryDisease: row.primary_disease,
          ...(row.disease_subtype !== null && { diseaseSubtype: row.disease_subtype }),
          ...(row.primary_or_metastasis !== null && {
            primaryOrMetastasis: row.primary_or_metastasis,
          }),
          ...(row.patient !== null && { patient: row.patient }),
          ...(row.sample_collection_site !== null && {
            sampleCollectionSite: row.sample_collection_site,
          }),
          ...(row.cellosaurus_id !== null && { cellosaurusId: row.cellosaurus_id }),
        }),
      ),
  };
}

/** Opens the `rna_cell_line_tcga_comparison` reader for one loaded database handle. */
export function createCellLineTcgaReader(db: ReadHandle): CellLineTcgaReader {
  const selectByLine = db.prepare<TcgaDbRow>(
    `SELECT cell_line, tcga_code, rank, enrichment_score, correlation
     FROM tcga_comparison
     WHERE cell_line = ?
     ORDER BY rank, enrichment_score DESC, correlation DESC, tcga_code`,
  );
  return {
    forLines(cellLines) {
      const byLine = new Map<string, readonly CellLineTcgaComparison[]>();
      for (const line of new Set(cellLines)) {
        const rows = selectByLine.all(line);
        if (rows.length > 0) {
          byLine.set(
            line,
            rows.map((row) => ({
              cellLine: row.cell_line,
              tcgaCode: row.tcga_code,
              rank: row.rank,
              enrichmentScore: row.enrichment_score,
              correlation: row.correlation,
            })),
          );
        }
      }
      return byLine;
    },
  };
}
