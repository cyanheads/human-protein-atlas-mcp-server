/**
 * @fileoverview Reads genes and keywords from HPA's table of all genes.
 * @module services/vocabulary/gene-table
 */

import type { GeneEntry, KeywordType } from './types.js';

export interface GeneTable {
  readonly genes: ReadonlyMap<string, GeneEntry>;
  readonly keywords: Readonly<Record<KeywordType, readonly string[]>>;
}

const HEADERS = {
  symbol: 'Gene',
  synonyms: 'Gene synonym',
  ensemblId: 'Ensembl',
  description: 'Gene description',
  uniprot: 'Uniprot',
  antibodies: 'Antibody',
  biological_process: 'Biological process',
  molecular_function: 'Molecular function',
  disease: 'Disease involvement',
} as const;
type Column = keyof typeof HEADERS;

const ENSEMBL_ID = /^ENSG\d{11}$/;

/**
 * Reads the table. Its 45 MB hold 136 columns, of which nine are used, so each
 * line is walked only as far as the last of them.
 *
 * @param proteinClasses HPA repeats two protein classes among a gene's diseases.
 *   Its keyword search doesn't know them, so they are no keywords here either.
 * @throws {Error} when a column is gone, or a line isn't a gene.
 */
export function readGeneTable(tsv: string, proteinClasses: readonly string[]): GeneTable {
  const headerEnd = lineEnd(tsv, 0);
  const header = tsv.slice(0, headerEnd).split('\t').map(unquote);
  const positions = Object.entries(HEADERS)
    .map(([column, name]) => ({ column: column as Column, at: header.indexOf(name), name }))
    .sort((a, b) => a.at - b.at);
  const gone = positions.filter(({ at }) => at === -1);
  if (gone.length > 0) {
    throw new Error(`HPA's gene table has no ${gone.map(({ name }) => name).join(' or ')} column.`);
  }

  const genes = new Map<string, GeneEntry>();
  const keywords = {
    disease: new Set<string>(),
    biological_process: new Set<string>(),
    molecular_function: new Set<string>(),
  };
  for (let start = headerEnd + 1; start < tsv.length; ) {
    const end = lineEnd(tsv, start);
    if (end > start) {
      const row = readRow(tsv, start, end, positions);
      if (!ENSEMBL_ID.test(row.ensemblId) || row.symbol === '') {
        throw new Error("A line of HPA's gene table holds no gene.");
      }
      genes.set(row.ensemblId, {
        ensemblId: row.ensemblId,
        symbol: row.symbol,
        synonyms: readList(row.synonyms),
        uniprot: readList(row.uniprot),
        description: row.description,
        antibodies: readList(row.antibodies),
      });
      for (const [type, values] of Object.entries(keywords)) {
        for (const value of readList(row[type as KeywordType])) values.add(value);
      }
    }
    start = end + 1;
  }
  if (genes.size === 0) throw new Error("HPA's gene table is empty.");
  for (const name of proteinClasses) keywords.disease.delete(name);

  return {
    genes,
    keywords: {
      disease: sorted(keywords.disease),
      biological_process: sorted(keywords.biological_process),
      molecular_function: sorted(keywords.molecular_function),
    },
  };
}

function lineEnd(tsv: string, from: number): number {
  const end = tsv.indexOf('\n', from);
  return end === -1 ? tsv.length : end;
}

function readRow(
  tsv: string,
  start: number,
  end: number,
  positions: readonly { at: number; column: Column }[],
): Record<Column, string> {
  const row = {} as Record<Column, string>;
  let cellStart = start;
  let index = 0;
  for (const { column, at } of positions) {
    for (; index < at; index++) {
      const tab = tsv.indexOf('\t', cellStart);
      if (tab === -1 || tab >= end) throw new Error("A line of HPA's gene table is cut off.");
      cellStart = tab + 1;
    }
    const tab = tsv.indexOf('\t', cellStart);
    row[column] = unquote(tsv.slice(cellStart, tab === -1 || tab > end ? end : tab));
  }
  return row;
}

/** Cells that hold a space are quoted, with a quote inside doubled. */
const unquote = (cell: string): string =>
  cell.startsWith('"') ? cell.trimEnd().slice(1, -1).replaceAll('""', '"') : cell.trim();

/** A few synonym lists lack the space after a comma. */
const readList = (cell: string): string[] => (cell === '' ? [] : cell.split(/,\s*/));

/** Alphabetical whatever the letter case, and the same on every machine. */
const sorted = (values: Iterable<string>): string[] =>
  Array.from(values, (value) => ({ value, key: value.toLowerCase() }))
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
    .map(({ value }) => value);
