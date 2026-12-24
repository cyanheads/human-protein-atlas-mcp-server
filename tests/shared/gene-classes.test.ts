/**
 * @fileoverview Tests for a gene's specificity class and its place in the secretome,
 * read from search rows of the atlas.
 * @module tests/shared/gene-classes.test
 */

import { describe, expect, it } from 'vitest';
import { classColumns, readClass } from '@/mcp-server/shared/gene-classes.js';
import { readSecretome, SECRETOME_COLUMN } from '@/mcp-server/shared/secretome.js';
import { joinRows } from '@/services/atlas/search-rows.js';
import type { SearchJsonRow, SearchRow } from '@/services/atlas/types.js';
import type { ClassSource } from '@/services/vocabulary/sources.js';
import type { ColumnId } from '@/services/vocabulary/types.js';
import { GENE_IDS, SEARCH_ROWS } from '../helpers/fixtures.js';
import { TEST_SNAPSHOT } from '../helpers/request-scope.js';

/** A gene's captured row, with some cells changed, as a search for these columns gives it. */
function rowOf(
  gene: keyof typeof GENE_IDS,
  columns: readonly ColumnId[],
  changes: SearchJsonRow = {},
): SearchRow {
  const row = SEARCH_ROWS.find((candidate) => candidate.Ensembl === GENE_IDS[gene]);
  const headersOf = new Map(columns.map((id) => [id, TEST_SNAPSHOT.columns.get(id) ?? []]));
  const [joined] = joinRows([[{ ...row, ...changes }]], headersOf).rows;
  if (!joined) throw new Error(`No row of ${gene}.`);
  return joined;
}

const classOf = (
  gene: keyof typeof GENE_IDS,
  source: ClassSource,
  { amongNeurons = false, changes }: { amongNeurons?: boolean; changes?: SearchJsonRow } = {},
) => readClass(rowOf(gene, classColumns(source, amongNeurons), changes), source, amongNeurons);

describe('the columns of a class', () => {
  it('are the class, its spread, score, and names, with tau where there is one', () => {
    expect(classColumns('tissue_rna')).toEqual([
      'rnats',
      'rnatd',
      'rnatss',
      'rnatsm',
      't_RNA__tau',
    ]);
    expect(classColumns('cancer_rna')).toEqual(['rnacas', 'rnacad', 'rnacass', 'rnacasm']);
  });

  it('are others for a class among neurons, which has no tau', () => {
    expect(classColumns('brain_cell_type_rna')).toContain('Brain_sn_RNA__tau');
    expect(classColumns('brain_cell_type_rna', true)).toEqual([
      'rnasnbns',
      'rnasnbnd',
      'rnasnbnss',
      'rnasnbnsm',
    ]);
  });
});

describe('a class', () => {
  it('has its spread, score, tau, and the names the gene is elevated in', () => {
    expect(classOf('ALB', 'tissue_rna')).toEqual({
      class: 'Tissue enriched',
      distribution: 'Detected in many',
      score: 134,
      tau: 0.87,
      elevatedIn: [{ name: 'liver', value: 198_523.8 }],
    });
  });

  it('keeps all names, in the order of the atlas', () => {
    expect(classOf('CEACAM5', 'cell_type_rna').elevatedIn).toEqual([
      { name: 'Colonocytes', value: 188.8 },
      { name: 'Esophageal apical cells', value: 58.5 },
      { name: 'Foveolar cells', value: 52.4 },
      { name: 'Goblet cells', value: 88.1 },
    ]);
  });

  it('has no score, tau, or names where the atlas has none', () => {
    expect(classOf('CYP3A4', 'immune_cell_rna')).toEqual({
      class: 'Not detected in immune cells',
      distribution: 'Not detected',
      elevatedIn: [],
    });
    expect(classOf('CYP3A4', 'tissue_protein_ms')).toEqual({
      class: 'Tissue enriched',
      distribution: 'Detected in some',
      tau: 0.85,
      elevatedIn: [{ name: 'liver', value: 110_494_763.1 }],
    });
  });

  it('names a cancer without its dataset', () => {
    expect(classOf('CEACAM5', 'cancer_rna').elevatedIn).toEqual([
      { name: 'Colon Adenocarcinoma', value: 1966.2 },
      { name: 'Rectum Adenocarcinoma', value: 2245.2 },
    ]);
  });

  it('names a tissue without the number of its sample', () => {
    const changes = {
      'RNA tissue specific nTPM': { 'skin 1': '12.5', 'stomach 1': '8.0', 'T cells 11': '1' },
    };
    expect(classOf('ALB', 'tissue_rna', { changes }).elevatedIn.map(({ name }) => name)).toEqual([
      'skin',
      'stomach',
      'T cells 11',
    ]);
  });

  it('keeps a number that is part of a cell type', () => {
    const changes = { 'RNA single cell type specific nCPM': { 'Alveolar cells type 1': '9' } };
    expect(classOf('ALB', 'cell_type_rna', { changes }).elevatedIn).toEqual([
      { name: 'Alveolar cells type 1', value: 9 },
    ]);
  });

  it('among neurons is the one of the neurons', () => {
    const { class: name, tau } = classOf('ALB', 'brain_cell_type_rna', { amongNeurons: true });
    expect(name).toBe('Low cell type specificity');
    expect(tau).toBeUndefined();
    expect(classOf('ALB', 'brain_cell_type_rna').tau).toBe(0.59);
  });
});

describe('the secretome', () => {
  it('is where the protein goes and what it does', () => {
    expect(readSecretome(TEST_SNAPSHOT, rowOf('ALB', [SECRETOME_COLUMN]))).toEqual({
      function: 'Transport',
      location: 'Secreted to blood',
    });
  });

  it('is empty for a protein that is not secreted', () => {
    expect(readSecretome(TEST_SNAPSHOT, rowOf('CYP3A4', [SECRETOME_COLUMN]))).toEqual({});
  });

  it('is what is left when a release lacks a part of it', () => {
    const row = rowOf('ALB', [SECRETOME_COLUMN]);
    const withColumns = (...columns: [ColumnId, readonly string[]][]) => ({
      ...TEST_SNAPSHOT,
      columns: new Map(columns),
    });
    expect(readSecretome(withColumns([SECRETOME_COLUMN, ['Secretome location']]), row)).toEqual({
      location: 'Secreted to blood',
    });
    expect(readSecretome(withColumns(), row)).toEqual({});
  });
});
