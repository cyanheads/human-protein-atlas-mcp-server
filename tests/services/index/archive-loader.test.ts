/**
 * @fileoverview Tests for loading a file: what makes one be refused, and what may be
 * different from the file the loader was written for.
 * @module tests/services/index/archive-loader.test
 */

import { setImmediate as nextTurn } from 'node:timers/promises';
import { describe, expect, it } from 'vitest';
import { FILE_LOADERS } from '@/services/index/file-loaders.js';
import { FileRefused } from '@/services/index/file-refused.js';
import { buildInMemory } from '@/services/index/index-file.js';
import type { IndexFile } from '@/services/index/types.js';
import {
  closeReadersAfterEach,
  dataFile,
  downloadOf,
  editCells,
  manyPairs,
  pairGene,
  readerOf,
} from '../../helpers/data-files.js';

const SLC30A8 = 'ENSG00000164756';
const EGFR = 'ENSG00000146648';

closeReadersAfterEach();

/** What the file is refused with. */
async function refusal(file: IndexFile, tsv: string): Promise<string> {
  const error = await readerOf(file, tsv).then(
    () => undefined,
    (reason: unknown) => reason,
  );
  if (!(error instanceof FileRefused)) throw new Error('Not refused.', { cause: error });
  return error.message;
}

const GENE_TISSUE = ['Gene', 'Gene name', 'Tissue'];
const COLUMNS: readonly (readonly [IndexFile, readonly string[]])[] = [
  ['rna_tissue_hpa', [...GENE_TISSUE, 'TPM', 'pTPM', 'nTPM']],
  ['rna_tissue_gtex', [...GENE_TISSUE, 'TPM', 'pTPM', 'nTPM']],
  [
    'rna_tissue_fantom',
    [...GENE_TISSUE, 'Tags per million', 'Scaled tags per million', 'Normalized tags per million'],
  ],
  ['cancer_data', ['Gene', 'Gene name', 'Cancer', 'High', 'Medium', 'Low', 'Not detected']],
  ['cancer_cptac', ['Cancer', 'Gene', 'Gene name', 'pval_adj', 'logFC']],
  ['interaction_consensus', ['ensembl_gene_id_1', 'ensembl_gene_id_2', 'datasets']],
  [
    'blood_pea_disease_de',
    [
      'Gene',
      'ENSG ID',
      'Binder',
      'Disease',
      'Class',
      'Control',
      'logFC',
      'p-value adjusted',
      'Seeds',
      'Mean importance',
    ],
  ],
];

const withoutColumns = (file: IndexFile, ...names: readonly string[]): string => {
  const [header = ''] = dataFile(file).split('\n');
  const dropped = new Set(names.map((name) => header.split('\t').indexOf(name)));
  return editCells(dataFile(file), (cells) => cells.filter((_, place) => !dropped.has(place)));
};

/** Changes one row, counted from 1 after the header. */
const editRow = (
  file: IndexFile,
  row: number,
  edit: (cells: string[]) => readonly string[],
): string => editCells(dataFile(file), (cells, at) => (at === row ? edit(cells) : cells));

/** Puts a value under one column of one row. */
const setCell = (file: IndexFile, row: number, column: string, value: string): string => {
  const [header = ''] = dataFile(file).split('\n');
  const place = header.split('\t').indexOf(column);
  return editRow(file, row, (cells) => cells.with(place, value));
};

describe('the columns', () => {
  it.each(COLUMNS)('of %s are all needed', async (file, columns) => {
    for (const column of columns) {
      expect(await refusal(file, withoutColumns(file, column))).toBe(
        `The file no longer has the column ${column}.`,
      );
    }
  });

  it('that are missing are all named', async () => {
    expect(await refusal('rna_tissue_hpa', withoutColumns('rna_tissue_hpa', 'TPM', 'nTPM'))).toBe(
      'The file no longer has the columns TPM, nTPM.',
    );
  });

  it('that carry a renamed header are missing', async () => {
    const renamed = dataFile('cancer_data').replace('Not detected', 'None');
    expect(await refusal('cancer_data', renamed)).toBe(
      'The file no longer has the column Not detected.',
    );
  });

  it.each(['', '\n', '<html><body>Down for maintenance</body></html>'])(
    'are missing from a file that is only %j',
    async (tsv) => {
      expect(await refusal('interaction_consensus', tsv)).toBe(
        'The file no longer has the columns ensembl_gene_id_1, ensembl_gene_id_2, datasets.',
      );
    },
  );

  it('may stand in another order, with one more between them', async () => {
    const moved = (file: IndexFile) =>
      editCells(dataFile(file), (cells, row) => [
        ...cells.toReversed().slice(0, 2),
        row === 0 ? 'Added in a later release' : '99',
        ...cells.toReversed().slice(2),
      ]);

    const tissues = await readerOf('rna_tissue_hpa', moved('rna_tissue_hpa'));
    expect(tissues.values(SLC30A8)?.get('pancreas')).toBe(49.4);
    const tags = await readerOf('rna_tissue_fantom', moved('rna_tissue_fantom'));
    expect(tags.values(SLC30A8)?.get('pancreas')).toBe(31.5);
    const stained = await readerOf('cancer_data', moved('cancer_data'));
    expect(stained.staining(EGFR)[0]).toEqual({
      cancer: 'colorectal cancer',
      high: 1,
      medium: 4,
      low: 5,
      notDetected: 2,
    });
    const tumors = await readerOf('cancer_cptac', moved('cancer_cptac'));
    expect(tumors.changes(EGFR)).toEqual([
      {
        cancerFileLabel: 'Renal cell carcinoma',
        log2FoldChange: 0.920732,
        adjustedP: 4.19045145964627e-26,
        adjustedPText: '4.19045145964627e-26',
      },
    ]);
    const pairs = await readerOf('interaction_consensus', moved('interaction_consensus'));
    expect(pairs.partners(EGFR).map(({ ensemblId }) => ensemblId)).toEqual([
      'ENSG00000000938',
      'ENSG00000071537',
    ]);
    const plasma = await readerOf('blood_pea_disease_de', moved('blood_pea_disease_de'));
    const { rows } = plasma.search({
      disease: 'Meningioma',
      control: 'healthy',
      direction: 'any',
      maxAdjustedP: 1,
      limit: 10,
      offset: 0,
    });
    expect(rows).toEqual([
      {
        disease: 'Meningioma',
        diseaseClass: 'Cancer',
        control: 'healthy',
        platform: 'olink',
        panel: 'Explore 1536',
        ensemblId: 'ENSG00000131095',
        assayId: 'OID21247',
        log2FoldChange: 0.327,
        adjustedP: 0.00686,
        adjustedPText: '6.86E-3',
        modelImportance: 16.3,
        modelSelectedIn: 7,
        modelRuns: 100,
      },
    ]);
  });
});

describe('the rows', () => {
  it.each([
    ['one cell too few', (cells: string[]) => cells.slice(0, -1)],
    ['one cell too many', (cells: string[]) => [...cells, '']],
  ])('are refused with %s', async (_what, edit) => {
    expect(await refusal('rna_tissue_hpa', editRow('rna_tissue_hpa', 3, edit))).toBe(
      'A row does not have as many cells as the header.',
    );
  });

  it.each<[IndexFile, usual: string]>([
    ['rna_tissue_hpa', '403,240'],
    ['rna_tissue_gtex', '279,608'],
    ['rna_tissue_fantom', '420,716'],
    ['cancer_data', '132,769'],
    ['cancer_cptac', '54,694'],
    ['interaction_consensus', '21,458'],
    ['blood_pea_disease_de', '338,029'],
  ])('of %s must be at least half as many as release 26.0 has', async (file, usual) => {
    const loading = buildInMemory(downloadOf(file, dataFile(file), { loader: FILE_LOADERS[file] }));
    await expect(loading).rejects.toThrow(
      new RegExp(`^The file has \\d+ rows, and at least ${usual} were expected\\.$`),
    );
  });

  it('are counted without the header and blank lines', async () => {
    const loader = FILE_LOADERS.interaction_consensus;
    const enough = buildInMemory(
      downloadOf('interaction_consensus', `${manyPairs(21_458)}\n\n`, { loader }),
    );
    const { handle, meta } = await enough;
    handle.close();
    expect(meta.rows).toBe(21_458);
    await expect(
      buildInMemory(downloadOf('interaction_consensus', manyPairs(21_457), { loader })),
    ).rejects.toThrow('The file has 21,457 rows, and at least 21,458 were expected.');
  });

  it('are read to the last one without a line break at the end', async () => {
    const reader = await readerOf('rna_tissue_gtex', dataFile('rna_tissue_gtex').trimEnd());
    expect(reader.values(SLC30A8)?.get('retina')).toBe(0.2);
  });

  it.each<[IndexFile, message: string]>([
    ['rna_tissue_hpa', 'A gene has two rows for one name.'],
    ['cancer_data', 'A gene has two rows for one name.'],
    ['cancer_cptac', 'A gene has two rows for one name.'],
    ['interaction_consensus', 'Rows that were unique or grouped by gene no longer are.'],
  ])('of %s are refused when one is there twice', async (file, message) => {
    const [header, first, ...rest] = dataFile(file).trimEnd().split('\n');
    const tsv = `${[header, first, first, ...rest].join('\n')}\n`;
    expect(await refusal(file, tsv)).toBe(message);
  });

  it('are refused when a gene has two for one name and the first is blank', async () => {
    const lines = setCell('rna_tissue_gtex', 1, 'nTPM', '').trimEnd().split('\n');
    const again = `${SLC30A8}\tSLC30A8\tliver\t0.0\t0.0\t7.7`;
    const tsv = `${lines.toSpliced(2, 0, again).join('\n')}\n`;
    expect(await refusal('rna_tissue_gtex', tsv)).toBe('A gene has two rows for one name.');
  });

  it('are refused when those of a gene are no longer together', async () => {
    const lines = dataFile('rna_tissue_hpa').trimEnd().split('\n');
    const [skin = ''] = lines.splice(4, 1);
    expect(await refusal('rna_tissue_hpa', `${[...lines, skin].join('\n')}\n`)).toBe(
      'Rows that were unique or grouped by gene no longer are.',
    );
  });
});

describe('the cells', () => {
  it.each<[IndexFile, column: string]>([
    ['rna_tissue_hpa', 'nTPM'],
    ['rna_tissue_fantom', 'Normalized tags per million'],
    ['cancer_data', 'Not detected'],
    ['cancer_cptac', 'logFC'],
    ['cancer_cptac', 'pval_adj'],
    ['blood_pea_disease_de', 'logFC'],
    ['blood_pea_disease_de', 'p-value adjusted'],
    ['blood_pea_disease_de', 'Seeds'],
    ['blood_pea_disease_de', 'Mean importance'],
  ])('of %s hold a number under %s', async (file, column) => {
    for (const text of ['n/a', 'NaN', 'Infinity', '1,5']) {
      expect(await refusal(file, setCell(file, 1, column, text))).toBe(
        'A cell that should hold a number does not.',
      );
    }
  });

  it('name one of the three comparison groups', async () => {
    const tsv = setCell('blood_pea_disease_de', 5, 'Control', 'Siblings');
    expect(await refusal('blood_pea_disease_de', tsv)).toBe(
      'A plasma row has an unknown comparison group.',
    );
  });

  it('name an assay of one of the two platforms', async () => {
    const tsv = setCell('blood_pea_disease_de', 5, 'Binder', 'HPA012345');
    expect(await refusal('blood_pea_disease_de', tsv)).toBe(
      'A plasma assay is neither an Olink nor a SomaScan one.',
    );
  });

  it('keep a letter of two bytes that two pieces of the download share', async () => {
    // One byte, then only letters of two: every piece ends inside one of them.
    const name = `x${'é'.repeat(300_000)}`;
    const tsv = editCells(dataFile('rna_tissue_gtex'), (cells, row) =>
      row === 3 ? cells.with(2, name) : cells,
    );
    const reader = await readerOf('rna_tissue_gtex', tsv);
    expect([...(reader.values(SLC30A8)?.keys() ?? [])]).toEqual(['liver', 'pancreas', name]);
  });
});

describe('a load', () => {
  const PAIRS = manyPairs();
  const load = (options: Parameters<typeof downloadOf>[2]) =>
    buildInMemory(downloadOf('interaction_consensus', PAIRS, options));

  it('reports the bytes it has read, up to all of them', async () => {
    const seen: number[] = [];
    const totals = new Set<number>();
    const { handle } = await load({
      onProgress(done, total) {
        seen.push(done);
        totals.add(total);
      },
    });
    handle.close();
    expect(seen.length).toBeGreaterThan(2);
    expect(seen).toEqual(seen.toSorted((a, b) => a - b));
    expect(seen.at(-1)).toBe(Buffer.byteLength(PAIRS));
    expect([...totals]).toEqual([Buffer.byteLength(PAIRS)]);
  });

  it('gives the event loop a turn after every piece', async () => {
    const turnOfPiece: number[] = [];
    let turn = 0;
    let isDone = false;
    const counting = (async () => {
      while (!isDone) {
        await nextTurn();
        turn += 1;
      }
    })();
    const { handle } = await load({ onProgress: () => void turnOfPiece.push(turn) });
    isDone = true;
    await counting;
    handle.close();
    expect(turnOfPiece.length).toBeGreaterThan(2);
    expect(new Set(turnOfPiece).size).toBe(turnOfPiece.length);
  });

  it('ends with the reason it was stopped for', async () => {
    const stop = new AbortController();
    const reason = new Error('The server is closing.');
    let pieces = 0;
    const loading = load({
      signal: stop.signal,
      onProgress() {
        pieces += 1;
        stop.abort(reason);
      },
    });
    await expect(loading).rejects.toBe(reason);
    expect(pieces).toBe(1);
  });

  it('keeps what the file was, for the next process', async () => {
    const { handle, meta } = await load({
      etag: '"17c-6"',
      lastModified: 'Tue, 10 Nov 2026 10:37:22 GMT',
    });
    const [etag] = handle
      .prepare<{ value: string }>("SELECT value FROM meta WHERE key = 'etag'")
      .all();
    expect(meta).toEqual({
      layout: '1',
      file: 'interaction_consensus',
      release: '26.0_2026-11-11',
      rows: 22_000,
      last_modified: 'Tue, 10 Nov 2026 10:37:22 GMT',
    });
    expect(etag?.value).toBe('"17c-6"');
    expect(handle.prepare('SELECT b FROM pair WHERE a = ?').all(pairGene(5_499))).toHaveLength(4);
    handle.close();
  });
});
