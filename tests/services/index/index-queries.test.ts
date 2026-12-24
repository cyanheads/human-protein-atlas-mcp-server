/**
 * @fileoverview Tests for reading the six files that hold rows by gene. Expected
 * values are the ones in the atlas's own files.
 * @module tests/services/index/index-queries.test
 */

import { describe, expect, it } from 'vitest';
import type { IndexFile } from '@/services/index/types.js';
import { closeReadersAfterEach, dataFile, editCells, readerOf } from '../../helpers/data-files.js';

const CEACAM5 = 'ENSG00000105388';
const EGFR = 'ENSG00000146648';
const OR4F5 = 'ENSG00000186092';
const SLC30A8 = 'ENSG00000164756';
/** Not in any file. */
const NO_GENE = 'ENSG00000999999';

closeReadersAfterEach();

const setCell = (file: IndexFile, row: number, place: number, value: string): string =>
  editCells(dataFile(file), (cells, at) => (at === row ? cells.with(place, value) : cells));

describe('values by tissue', () => {
  it.each<[IndexFile & `rna_tissue_${string}`, tissues: string[], values: Record<string, number>]>([
    [
      'rna_tissue_hpa',
      ['kidney', 'liver', 'pancreas', 'skin', 'testis'],
      { kidney: 3.8, liver: 0, pancreas: 49.4, skin: 0.7, testis: 1.6 },
    ],
    ['rna_tissue_gtex', ['liver', 'pancreas', 'retina'], { liver: 0, pancreas: 12.3, retina: 0.2 }],
    [
      'rna_tissue_fantom',
      ['kidney', 'pancreas', 'retina'],
      { kidney: 0, pancreas: 31.5, retina: 4.1 },
    ],
  ])('of %s are the normalized ones, zeros included', async (file, tissues, values) => {
    const reader = await readerOf(file);
    expect(reader.tissues).toEqual(tissues);
    expect(Object.fromEntries(reader.values(SLC30A8) ?? [])).toEqual(values);
  });

  it('are those of the gene asked for', async () => {
    const reader = await readerOf('rna_tissue_hpa');
    expect([...(reader.values(OR4F5) ?? [])]).toEqual([
      ['liver', 0],
      ['pancreas', 0],
    ]);
  });

  it('are undefined for a gene the file lacks', async () => {
    const reader = await readerOf('rna_tissue_fantom');
    expect(reader.values(OR4F5)).toBeUndefined();
    expect(reader.values(NO_GENE)).toBeUndefined();
    expect(reader.values('')).toBeUndefined();
  });

  it('leave out a blank, which is not a zero', async () => {
    const reader = await readerOf('rna_tissue_gtex', setCell('rna_tissue_gtex', 2, 5, ''));
    expect([...(reader.values(SLC30A8) ?? [])]).toEqual([
      ['liver', 0],
      ['retina', 0.2],
    ]);
    // The file still has the tissue.
    expect(reader.tissues).toEqual(['liver', 'pancreas', 'retina']);
  });

  it('are none, and not undefined, for a gene with only blanks', async () => {
    const blank = editCells(dataFile('rna_tissue_gtex'), (cells, row) =>
      row === 0 ? cells : cells.with(5, ' '),
    );
    expect((await readerOf('rna_tissue_gtex', blank)).values(SLC30A8)).toEqual(new Map());
  });

  it('take any text as the name of a tissue', async () => {
    const reader = await readerOf('rna_tissue_gtex', setCell('rna_tissue_gtex', 2, 2, '__proto__'));
    expect(reader.values(SLC30A8)?.get('__proto__')).toBe(12.3);
    expect(reader.values(SLC30A8)?.size).toBe(3);
  });
});

describe('tumor staining', () => {
  it('counts the patients at each level', async () => {
    const reader = await readerOf('cancer_data');
    expect(reader.staining(CEACAM5)).toEqual([
      { cancer: 'cervical cancer', high: 3, medium: 3, low: 4, notDetected: 1 },
      { cancer: 'colorectal cancer', high: 6, medium: 4, low: 0, notDetected: 0 },
      { cancer: 'lymphoma', high: 0, medium: 0, low: 0, notDetected: 12 },
    ]);
    expect(reader.staining(EGFR).map(({ cancer }) => cancer)).toEqual([
      'colorectal cancer',
      'glioma',
    ]);
  });

  it('is empty for a gene the file lacks', async () => {
    expect((await readerOf('cancer_data')).staining(NO_GENE)).toEqual([]);
  });

  it('leaves out a cancer with a blank count', async () => {
    const reader = await readerOf('cancer_data', setCell('cancer_data', 2, 4, ''));
    expect(reader.staining(CEACAM5).map(({ cancer }) => cancer)).toEqual([
      'cervical cancer',
      'lymphoma',
    ]);
  });
});

describe('protein in tumors against normal tissue', () => {
  it('keeps the p-value as it was published beside the number', async () => {
    const reader = await readerOf('cancer_cptac');
    expect(reader.changes(CEACAM5)).toEqual([
      {
        cancerFileLabel: 'Uterine CEC',
        log2FoldChange: 0.871098,
        adjustedP: 1,
        adjustedPText: '1',
      },
      {
        cancerFileLabel: 'Pancreatic DAC',
        log2FoldChange: 1.21883,
        adjustedP: 1.34083776287961e-11,
        adjustedPText: '0.0000000000134083776287961',
      },
      {
        cancerFileLabel: 'Head and Neck SQCC',
        log2FoldChange: -0.726367,
        adjustedP: 0.0221171721145707,
        adjustedPText: '0.0221171721145707',
      },
    ]);
  });

  it('is empty for a gene the file lacks', async () => {
    expect((await readerOf('cancer_cptac')).changes(NO_GENE)).toEqual([]);
  });

  it.each([
    ['p-value', 3],
    ['fold change', 4],
  ])('leaves out a cancer with a blank %s', async (_what, place) => {
    const reader = await readerOf('cancer_cptac', setCell('cancer_cptac', 1, place, ''));
    expect(reader.changes(CEACAM5).map(({ cancerFileLabel }) => cancerFileLabel)).toEqual([
      'Pancreatic DAC',
      'Head and Neck SQCC',
    ]);
  });
});

describe('partners', () => {
  it('come in the order of their IDs, with the datasets apart', async () => {
    const reader = await readerOf('interaction_consensus');
    expect(reader.partners(EGFR)).toEqual([
      { ensemblId: 'ENSG00000000938', datasets: ['intact', 'biogrid'] },
      { ensemblId: 'ENSG00000071537', datasets: ['intact', 'biogrid', 'rosettafold2ppi'] },
    ]);
  });

  it('are listed from either side', async () => {
    const reader = await readerOf('interaction_consensus');
    expect(reader.partners('ENSG00000071537')).toEqual([
      { ensemblId: EGFR, datasets: ['intact', 'biogrid', 'rosettafold2ppi'] },
    ]);
  });

  it('are none for a gene the file lacks', async () => {
    expect((await readerOf('interaction_consensus')).partners(NO_GENE)).toEqual([]);
  });
});

describe('cell lines', () => {
  it('folds Head and Neck cancer to Head and neck cancer and keeps blank metadata omitted', async () => {
    const reader = await readerOf('rna_cell_lines');
    expect(reader.diseases).toContain('Head and neck cancer');
    expect(reader.diseases).not.toContain('Head and Neck cancer');

    const bySnapshotName = reader.byDisease('Head and neck cancer');
    const byTsvName = reader.byDisease('Head and Neck cancer');
    expect(bySnapshotName).toEqual(byTsvName);
    expect(bySnapshotName).toEqual([
      {
        cellLine: 'A-253',
        cancerCellLine: true,
        primaryDisease: 'Head and neck cancer',
        diseaseSubtype: 'Squamous Cell Carcinoma, salivary gland',
        primaryOrMetastasis: 'Primary',
        patient: 'Male, 54',
        sampleCollectionSite: 'Upper aerodigestive tract',
        cellosaurusId: 'CVCL_1060',
      },
      {
        cellLine: 'BICR 10',
        cancerCellLine: true,
        primaryDisease: 'Head and neck cancer',
        diseaseSubtype: 'Squamous Cell Carcinoma, oral',
        primaryOrMetastasis: 'Primary',
        sampleCollectionSite: 'Upper_aerodigestive_tract',
        cellosaurusId: 'CVCL_2307',
      },
    ]);
  });

  it('omits blank cells across sparse cancer and non-cancerous lines without fabricating defaults', async () => {
    const reader = await readerOf('rna_cell_lines');
    const colorectal = reader.byDisease('Colorectal cancer');
    expect(colorectal.find((line) => line.cellLine === 'C170')).toEqual({
      cellLine: 'C170',
      cancerCellLine: true,
      primaryDisease: 'Colorectal cancer',
      cellosaurusId: 'CVCL_S959',
    });

    const uncategorized = reader.byDisease('Uncategorized');
    expect(uncategorized).toEqual([
      {
        cellLine: 'AF22',
        cancerCellLine: false,
        primaryDisease: 'Uncategorized',
        patient: 'Female, 36',
      },
    ]);
  });

  it('refuses invalid Cancer cell line flags or blank required cells', async () => {
    const badFlag = setCell('rna_cell_lines', 1, 1, 'Maybe');
    await expect(readerOf('rna_cell_lines', badFlag)).rejects.toThrow(
      'unexpected Cancer cell line value',
    );
    const blankName = setCell('rna_cell_lines', 1, 0, '');
    await expect(readerOf('rna_cell_lines', blankName)).rejects.toThrow('no cell line name');
  });
});

describe('cell line TCGA tumor comparisons', () => {
  it('returns comparisons keyed by cell line, omitting uncompared lines', async () => {
    const reader = await readerOf('rna_cell_line_tcga_comparison');
    const found = reader.forLines(['KPL-4', '769-P', 'A3/Kawakami']);
    expect(found.get('A3/Kawakami')).toBeUndefined();
    expect(found.get('KPL-4')).toEqual([
      { cellLine: 'KPL-4', tcgaCode: 'LGG', rank: 79, enrichmentScore: 0.751, correlation: 0.67 },
      { cellLine: 'KPL-4', tcgaCode: 'GBM', rank: 79, enrichmentScore: 0.642, correlation: 0.698 },
    ]);
    expect(found.get('769-P')?.map(({ tcgaCode, rank }) => [tcgaCode, rank])).toEqual([
      ['KIRP', 6],
      ['KIRC', 18],
      ['KICH', 18],
    ]);
  });

  it('refuses non-integer or non-positive ranks and blank metrics', async () => {
    await expect(
      readerOf(
        'rna_cell_line_tcga_comparison',
        setCell('rna_cell_line_tcga_comparison', 1, 2, '0'),
      ),
    ).rejects.toThrow('invalid Rank');
    await expect(
      readerOf('rna_cell_line_tcga_comparison', setCell('rna_cell_line_tcga_comparison', 1, 3, '')),
    ).rejects.toThrow('missing enrichment score or correlation');
  });
});
