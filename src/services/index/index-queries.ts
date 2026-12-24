/**
 * @fileoverview Reads the loaded files: values by tissue, tumor staining, tumor
 * against normal tissue, and protein partners. Plasma disease profiles have a
 * reader of their own.
 * @module services/index/index-queries
 */

import { createCellLineReader, createCellLineTcgaReader } from './cell-line-reader.js';
import { createDiseaseReader } from './disease-reader.js';
import type { StainingCounts, TumorChange } from './file-loaders.js';
import type { FileMeta } from './index-file.js';
import type { ReadHandle } from './sqlite.js';
import type { IndexFile, IndexReaders, TissueValueReader } from './types.js';

type ReaderFactories = {
  readonly [K in IndexFile]: (db: ReadHandle, meta: FileMeta) => IndexReaders[K];
};

/** A gene's stored values by name, in the file's order. Undefined when the file lacks the gene. */
function geneValues<T>(db: ReadHandle): (ensemblId: string) => [string, T][] | undefined {
  const select = db.prepare<{ data: string }>('SELECT data FROM gene_values WHERE ensembl_id = ?');
  return (ensemblId) => {
    const row = select.get(ensemblId);
    // Written by this file's loader, under the layout version that was checked on opening.
    return row && Object.entries(JSON.parse(row.data) as Record<string, T>);
  };
}

function readTissueValues(db: ReadHandle, meta: FileMeta): TissueValueReader {
  const valuesOf = geneValues<number>(db);
  return {
    tissues: meta.names ?? [],
    values(ensemblId) {
      const values = valuesOf(ensemblId);
      return values && new Map(values);
    },
  };
}

const READERS: ReaderFactories = {
  rna_tissue_hpa: readTissueValues,
  rna_tissue_gtex: readTissueValues,
  rna_tissue_fantom: readTissueValues,

  cancer_data(db) {
    const countsOf = geneValues<StainingCounts>(db);
    return {
      staining: (ensemblId) =>
        (countsOf(ensemblId) ?? []).map(([cancer, [high, medium, low, notDetected]]) => ({
          cancer,
          high,
          medium,
          low,
          notDetected,
        })),
    };
  },

  cancer_cptac(db) {
    const changesOf = geneValues<TumorChange>(db);
    return {
      changes: (ensemblId) =>
        (changesOf(ensemblId) ?? []).map(([cancerFileLabel, [adjustedPText, log2FoldChange]]) => ({
          cancerFileLabel,
          log2FoldChange,
          adjustedP: Number(adjustedPText),
          adjustedPText,
        })),
    };
  },

  interaction_consensus(db) {
    const select = db.prepare<{ b: string; datasets: string }>(
      'SELECT b, datasets FROM pair WHERE a = ? ORDER BY b',
    );
    return {
      partners: (ensemblId) =>
        select
          .all(ensemblId)
          .map(({ b, datasets }) => ({ ensemblId: b, datasets: datasets.split('_') })),
    };
  },

  blood_pea_disease_de: createDiseaseReader,
  rna_cell_lines: createCellLineReader,
  rna_cell_line_tcga_comparison: createCellLineTcgaReader,
};

/** The reader of one loaded file. It prepares its queries once, and works until the handle is closed. */
export const createReader = <K extends IndexFile>(
  file: K,
  db: ReadHandle,
  meta: FileMeta,
): IndexReaders[K] => READERS[file](db, meta);
