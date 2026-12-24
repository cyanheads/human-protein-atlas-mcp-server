/**
 * @fileoverview Tests for the plasma disease profiles: which rows a request finds, in
 * which order, and what is said about the ones it doesn't. The 29 rows are the atlas's
 * own, and expected values were counted in the file.
 * @module tests/services/index/disease-reader.test
 */

import { describe, expect, it } from 'vitest';
import { diseaseNames } from '@/services/index/disease-names.js';
import type { DiseaseQuery, DiseaseRow } from '@/services/index/types.js';
import { closeReadersAfterEach, dataFile, editCells, readerOf } from '../../helpers/data-files.js';

const GFAP = 'ENSG00000131095';
const VEGFA = 'ENSG00000112715';
/** One assay binds both. */
const PINX1 = 'ENSG00000254093';
const PINX1_TWIN = 'ENSG00000258724';
const NO_GENE = 'ENSG00000999999';

closeReadersAfterEach();

const plasma = (tsv?: string) => readerOf('blood_pea_disease_de', tsv);

/** Every row against all other diseases, unless said otherwise. */
const query = (changes: Partial<DiseaseQuery> = {}): DiseaseQuery => ({
  control: 'all_other',
  direction: 'any',
  maxAdjustedP: 1,
  limit: 100,
  offset: 0,
  ...changes,
});

const assays = (rows: readonly DiseaseRow[]): string[] => rows.map(({ assayId }) => assayId);

/** By fold change, whatever its sign: Olink first, and the ties by p and then by assay. */
const VASCULITIS_OLINK = ['OID44389', 'OID42508', 'OID41875', 'OID42750', 'OID43110'];
const VASCULITIS_SOMASCAN = [
  'seq.19437.61',
  'seq.14032.2',
  'seq.4867.15',
  'seq.2597.8',
  'seq.27201.39',
  'seq.27211.20',
  'seq.20126.19',
  'seq.3034.1',
  'seq.15306.20',
  'seq.35282.1',
];
const VASCULITIS = [...VASCULITIS_OLINK, ...VASCULITIS_SOMASCAN];

describe('a search', () => {
  it('ranks by fold change inside each platform, never across', async () => {
    const page = (await plasma()).search(query({ disease: 'Vasculitis' }));
    expect(assays(page.rows)).toEqual(VASCULITIS);
    expect(page.total).toBe(15);
    expect(page.groups).toEqual([
      { platform: 'olink', panel: 'Explore HT', total: 5 },
      { platform: 'somascan', total: 10 },
    ]);
    // The first SomaScan change is larger than most of Olink's before it.
    expect(page.rows[5]).toMatchObject({ platform: 'somascan', log2FoldChange: 0.326 });
    expect(page.rows[5]).not.toHaveProperty('panel');
    expect(page.rows[4]).toMatchObject({
      platform: 'olink',
      panel: 'Explore HT',
      log2FoldChange: 0.006,
    });
  });

  it('gives a row as the file has it', async () => {
    const { rows } = (await plasma()).search(query({ disease: 'Glioma', limit: 1 }));
    expect(rows).toEqual([
      {
        disease: 'Glioma',
        diseaseClass: 'Cancer',
        control: 'all_other',
        platform: 'olink',
        panel: 'Explore 1536',
        ensemblId: GFAP,
        assayId: 'OID21247',
        log2FoldChange: 3.624,
        // Smaller than a number holds in full.
        adjustedP: 1.002e-320,
        adjustedPText: '10.02E-321',
        modelImportance: 100,
        modelRuns: 100,
        modelSelectedIn: 100,
      },
    ]);
  });

  it('tells a blank in the model columns from a zero and pairs modelRuns by binder prefix', async () => {
    const reader = await plasma();
    const modelOf = (assayId: string, changes: Partial<DiseaseQuery>) => {
      const row = reader.search(query(changes)).rows.find((found) => found.assayId === assayId);
      return (
        row && {
          importance: row.modelImportance,
          runs: row.modelRuns,
          selectedIn: row.modelSelectedIn,
        }
      );
    };
    expect(modelOf('OID21005', { disease: 'Glioma' })).toEqual({
      importance: 0,
      runs: 100,
      selectedIn: 1,
    });
    expect(modelOf('OID20650', { disease: 'Glioma' })).toEqual({
      importance: undefined,
      runs: 100,
      selectedIn: 0,
    });
    expect(modelOf('seq.4867.15', { disease: 'Vasculitis' })).toEqual({
      importance: 7.9,
      runs: 10,
      selectedIn: 1,
    });
    const [untrained] = reader.search(query({ disease: 'Vasculitis' })).rows;
    expect(untrained).not.toHaveProperty('modelImportance');
    expect(untrained).not.toHaveProperty('modelRuns');
    expect(untrained).not.toHaveProperty('modelSelectedIn');
  });

  it('groups Olink panels in order (Explore 1536, Explore HT, other OID) before SomaScan', async () => {
    const header = dataFile('blood_pea_disease_de').split('\n')[0];
    const tsv = [
      header,
      `GFAP\t${GFAP}\tOID90001\tGlioma\tCancer\tAll other diseases\t9.0\t1.00E-10\t5\t50.0\t\t\t`,
      `GFAP\t${GFAP}\tOID43999\tGlioma\tCancer\tAll other diseases\t5.0\t1.00E-10\t10\t96.6\t\t\t`,
      `GFAP\t${GFAP}\tOID21378\tGlioma\tCancer\tAll other diseases\t1.0\t1.00E-10\t48\t13.9\t\t\t`,
      `GFAP\t${GFAP}\tseq.15565.102\tGlioma\tCancer\tAll other diseases\t8.0\t1.00E-10\t6\t34.4\t\t\t`,
    ].join('\n');
    const page = (await plasma(`${tsv}\n`)).search(query({ disease: 'Glioma' }));
    expect(assays(page.rows)).toEqual(['OID21378', 'OID43999', 'OID90001', 'seq.15565.102']);
    expect(page.groups).toEqual([
      { platform: 'olink', panel: 'Explore 1536', total: 1 },
      { platform: 'olink', panel: 'Explore HT', total: 1 },
      { platform: 'olink', total: 1 },
      { platform: 'somascan', total: 1 },
    ]);
    expect(page.rows[0]).toMatchObject({
      panel: 'Explore 1536',
      modelSelectedIn: 48,
      modelRuns: 100,
    });
    expect(page.rows[1]).toMatchObject({ panel: 'Explore HT', modelSelectedIn: 10, modelRuns: 10 });
    expect(page.rows[2]).toMatchObject({ modelSelectedIn: 5 });
    expect(page.rows[2]).not.toHaveProperty('panel');
    expect(page.rows[2]).not.toHaveProperty('modelRuns');
    expect(page.rows[3]).toMatchObject({ modelSelectedIn: 6, modelRuns: 10 });
    expect(page.rows[3]).not.toHaveProperty('panel');
  });

  it.each<[Partial<DiseaseQuery>, string[]]>([
    [{ control: 'healthy' }, ['OID21247', 'OID20650', 'OID21005']],
    [{ control: 'class' }, ['OID21247', 'OID20650', 'OID21005']],
    [{ control: 'all_other' }, ['OID21247', 'OID20650', 'OID21005']],
    [{ control: 'healthy', direction: 'down' }, []],
    [{ control: 'class', direction: 'down' }, ['OID20650', 'OID21005']],
    [{ direction: 'up' }, ['OID21247']],
    [{ direction: 'down' }, ['OID20650', 'OID21005']],
    [{ maxAdjustedP: 0.00417 }, ['OID21247', 'OID20650']],
    [{ maxAdjustedP: 0.004169 }, ['OID21247']],
    [{ maxAdjustedP: 0 }, []],
    [{ platform: 'somascan' }, []],
    [{ platform: 'olink', ensemblIds: [VEGFA] }, ['OID20650']],
    [{ ensemblIds: [VEGFA, GFAP, VEGFA] }, ['OID21247', 'OID20650']],
  ])('of glioma with %j finds %j', async (filters, found) => {
    const page = (await plasma()).search(query({ disease: 'Glioma', ...filters }));
    expect(assays(page.rows)).toEqual(found);
    expect(page.total).toBe(found.length);
  });

  it('finds every assay of a gene', async () => {
    const page = (await plasma()).search(
      query({ disease: 'Vasculitis', ensemblIds: [VEGFA], platform: 'somascan' }),
    );
    expect(assays(page.rows)).toEqual([
      'seq.19437.61',
      'seq.14032.2',
      'seq.4867.15',
      'seq.2597.8',
      'seq.27201.39',
      'seq.27211.20',
    ]);
  });

  it('finds an assay under each gene it binds', async () => {
    const reader = await plasma();
    const genes = (changes: Partial<DiseaseQuery>) =>
      reader.search(query(changes)).rows.map(({ ensemblId, assayId }) => [ensemblId, assayId]);
    expect(genes({ disease: 'Malaria' })).toEqual([
      [PINX1, 'seq.29930.25'],
      [PINX1_TWIN, 'seq.29930.25'],
    ]);
    expect(genes({ ensemblIds: [PINX1_TWIN] })).toEqual([[PINX1_TWIN, 'seq.29930.25']]);
  });

  it('goes over all diseases when none is named, keeping Olink panels separate', async () => {
    const page = (await plasma()).search(query({ ensemblIds: [GFAP], platform: 'olink' }));
    expect(page.rows.map(({ disease, assayId }) => [disease, assayId])).toEqual([
      ['Glioma', 'OID21247'],
      ['Meningioma', 'OID21247'],
      ['Vasculitis', 'OID42508'],
    ]);
    expect(page.groups).toEqual([
      { platform: 'olink', panel: 'Explore 1536', total: 2 },
      { platform: 'olink', panel: 'Explore HT', total: 1 },
    ]);
  });

  it('breaks a tie in fold change by p', async () => {
    const tsv = editCells(dataFile('blood_pea_disease_de'), (cells) =>
      cells[2] === 'OID43110' ? cells.with(7, '9.00E-1') : cells,
    );
    const page = (await plasma(tsv)).search(query({ disease: 'Vasculitis', platform: 'olink' }));
    expect(assays(page.rows)).toEqual(['OID44389', 'OID42508', 'OID43110', 'OID41875', 'OID42750']);
  });

  it.each<[Partial<DiseaseQuery>]>([
    [{ disease: 'Gout' }],
    // Names are matched before the search, so it takes them exactly.
    [{ disease: 'vasculitis' }],
    [{ disease: "Vasculitis' OR 1=1 --" }],
    [{ disease: 'Vasculitis', control: 'healthy' }],
    [{ ensemblIds: [NO_GENE] }],
    [{ ensemblIds: [] }],
    [{ ensemblIds: ['") OR 1=1 --'] }],
  ])('with %j finds nothing', async (filters) => {
    expect((await plasma()).search(query(filters))).toEqual({ groups: [], rows: [], total: 0 });
  });
});

describe('the pages of a search', () => {
  const page = async (offset: number, limit: number) =>
    (await plasma()).search(query({ disease: 'Vasculitis', limit, offset }));

  it('start at the next row, through both platforms and all ties', async () => {
    const found: string[] = [];
    for (let offset = 0; offset < 15; offset += 4) {
      const { rows, total, groups } = await page(offset, 4);
      expect(total).toBe(15);
      expect(groups.map((group) => group.total)).toEqual([5, 10]);
      found.push(...assays(rows));
    }
    expect(found).toEqual(VASCULITIS);
  });

  it('have one in the middle', async () => {
    expect(assays((await page(3, 4)).rows)).toEqual([
      'OID42750',
      'OID43110',
      'seq.19437.61',
      'seq.14032.2',
    ]);
  });

  it('end with a shorter one', async () => {
    expect(assays((await page(12, 4)).rows)).toEqual(['seq.3034.1', 'seq.15306.20', 'seq.35282.1']);
  });

  it.each([15, 16, 1_000_000_000])('are empty from row %i on, and still count', async (offset) => {
    const { rows, total, groups } = await page(offset, 4);
    expect(rows).toEqual([]);
    expect(total).toBe(15);
    expect(groups).toHaveLength(2);
  });
});

describe('what the file covers', () => {
  it('counts the rows of each comparison, whatever their p', async () => {
    const reader = await plasma();
    expect(reader.coverage({ disease: 'Vasculitis' }, 'all_other')).toEqual({
      closest: expect.objectContaining({ assayId: 'OID44389', adjustedPText: '3.40E-28' }),
      comparisons: [
        { control: 'all_other', platform: 'olink', rows: 5 },
        { control: 'all_other', platform: 'somascan', rows: 10 },
      ],
      diseases: 1,
    });
    expect(reader.coverage({ disease: 'Glioma' }, 'healthy').comparisons).toEqual([
      { control: 'healthy', platform: 'olink', rows: 3 },
      { control: 'class', platform: 'olink', rows: 3 },
      { control: 'all_other', platform: 'olink', rows: 3 },
    ]);
  });

  it('has no closest row under a control the disease was not compared with', async () => {
    const coverage = (await plasma()).coverage({ disease: 'Vasculitis' }, 'healthy');
    expect(coverage).not.toHaveProperty('closest');
    expect(coverage.diseases).toBe(0);
    expect(coverage.comparisons).toHaveLength(2);
  });

  it('names the closest row by p, then by fold change', async () => {
    const reader = await plasma();
    const closest = (ensemblIds: string[], disease?: string) =>
      reader.coverage({ ensemblIds, disease }, 'all_other').closest;
    expect(closest([GFAP], 'Vasculitis')).toMatchObject({ assayId: 'OID42508' });
    expect(closest([GFAP])).toMatchObject({ disease: 'Glioma', assayId: 'OID21247' });
    // STAG1, MEGF11, and SORBS1 are level, and SP140 and JCHAIN have a lower p.
    expect(
      closest(['ENSG00000118007', 'ENSG00000157890', 'ENSG00000079263', 'ENSG00000132465']),
    ).toMatchObject({ assayId: 'seq.15306.20' });
  });

  it('counts the diseases a gene was measured in', async () => {
    const reader = await plasma();
    expect(reader.coverage({ ensemblIds: [GFAP] }, 'all_other').diseases).toBe(3);
    expect(reader.coverage({ ensemblIds: [GFAP] }, 'healthy').diseases).toBe(2);
    expect(reader.coverage({}, 'all_other').diseases).toBe(4);
  });

  it('is empty for a gene the file lacks', async () => {
    expect((await plasma()).coverage({ ensemblIds: [NO_GENE] }, 'all_other')).toEqual({
      comparisons: [],
      diseases: 0,
    });
  });

  it('says whether a disease was compared with a group', async () => {
    const reader = await plasma();
    expect(reader.hasControl({ disease: 'Glioma' }, 'healthy')).toBe(true);
    expect(reader.hasControl({ disease: 'Vasculitis' }, 'healthy')).toBe(false);
    expect(reader.hasControl({ disease: 'Glioma', platform: 'somascan' }, 'healthy')).toBe(false);
    expect(reader.hasControl({ ensemblIds: [VEGFA] }, 'class')).toBe(true);
    expect(reader.hasControl({ ensemblIds: [] }, 'all_other')).toBe(false);
  });
});

describe('the list of diseases', () => {
  it('has each with its class and comparisons, by name', async () => {
    expect((await plasma()).diseases).toEqual([
      {
        name: 'Glioma',
        class: 'Cancer',
        comparisons: [
          { control: 'healthy', platform: 'olink' },
          { control: 'class', platform: 'olink' },
          { control: 'all_other', platform: 'olink' },
        ],
      },
      {
        name: 'Malaria',
        class: 'Infection',
        comparisons: [{ control: 'all_other', platform: 'somascan' }],
      },
      {
        name: 'Meningioma',
        class: 'Cancer',
        comparisons: [
          { control: 'healthy', platform: 'olink' },
          { control: 'class', platform: 'olink' },
          { control: 'all_other', platform: 'olink' },
        ],
      },
      {
        name: 'Vasculitis',
        class: 'Autoimmune',
        comparisons: [
          { control: 'all_other', platform: 'olink' },
          { control: 'all_other', platform: 'somascan' },
        ],
      },
    ]);
  });

  it.each([
    ['fold change', 6],
    ['p-value', 7],
  ])('leaves out a comparison whose rows all have a blank %s', async (_what, place) => {
    const tsv = editCells(dataFile('blood_pea_disease_de'), (cells) =>
      cells[3] === 'Malaria' ? cells.with(place, '') : cells,
    );
    const reader = await plasma(tsv);
    expect(reader.diseases[1]).toEqual({ name: 'Malaria', class: 'Infection', comparisons: [] });
    expect(reader.search(query({ disease: 'Malaria' })).total).toBe(0);
    expect(reader.hasControl({ disease: 'Malaria' }, 'all_other')).toBe(false);
  });

  it('takes a name as people type it', async () => {
    const names = editCells(dataFile('blood_pea_disease_de'), (cells) =>
      cells[3] === 'Glioma'
        ? cells.with(3, "Parkinson's disease")
        : cells[3] === 'Malaria'
          ? cells.with(3, 'Sjögrens syndrome')
          : cells,
    );
    const list = diseaseNames(await plasma(names));
    const found = (typed: string) => list.find(typed)?.entry.value;
    for (const typed of [
      "Parkinson's disease",
      'Parkinson\u2019s disease',
      'parkinson\u2018s  DISEASE',
      ' Parkinsons disease ',
    ]) {
      expect(found(typed)).toBe("Parkinson's disease");
    }
    for (const typed of ['Sjögrens syndrome', 'Sjo\u0308grens syndrome', 'sjogrens syndrome']) {
      expect(found(typed)).toBe('Sjögrens syndrome');
    }
    expect(found('Gout')).toBeUndefined();
    expect(list).toMatchObject({ topic: 'diseases', holds: '4 conditions' });
  });
});
