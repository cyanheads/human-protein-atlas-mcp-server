/**
 * @fileoverview Tests for searches: how one is split and joined again, what HPA is
 * sent, and what is said when HPA leaves something out or refuses.
 * @module tests/services/atlas/search-api.test
 */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { createMockContext, type MockContextLogger } from '@cyanheads/mcp-ts-core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SearchJsonRow } from '@/services/atlas/types.js';
import type { Clause, ClauseFilter } from '@/services/vocabulary/types.js';
import { BUNDLED_SNAPSHOT } from '../../helpers/bundled-snapshot.js';
import { settle, settleError } from '../../helpers/clock.js';
import {
  delayed,
  fails,
  finds,
  importFresh,
  readSearch,
  SEARCH_URL,
  type SearchTable,
  sends,
  useFakeAtlas,
} from '../../helpers/fake-atlas.js';
import { GENE_IDS, SEARCH_ROWS } from '../../helpers/fixtures.js';
import { createScope, TEST_SNAPSHOT } from '../../helpers/request-scope.js';

const { ALB, CEACAM5, CYP3A4, OR4F5, SLC30A8 } = GENE_IDS;
const TABLE: SearchTable = { rows: SEARCH_ROWS, columns: TEST_SNAPSHOT.columns };
const MAX_BYTES = 8000;

const atlas = useFakeAtlas();
let api: typeof import('@/services/atlas/search-api.js');

beforeEach(async () => {
  api = await importFresh(() => import('@/services/atlas/search-api.js'));
});

const clause = (text: string, filter: ClauseFilter = 'location'): Clause => ({
  filter,
  text,
  applied: text,
});

/** Gene IDs that aren't in the table, so that HPA finds nothing for them. */
const otherIds = (count: number): string[] =>
  Array.from({ length: count }, (_, index) => `ENSG9${String(index).padStart(10, '0')}`);

const byteLength = (text: string): number => new TextEncoder().encode(text).length;

/** Every gene and column that was asked for, once per request that asked. */
const askedCells = (): string[] =>
  atlas.urls.flatMap((url) => {
    const { genes, columns } = readSearch(url);
    return genes.flatMap((gene) =>
      columns.filter((column) => column !== 'eg').map((column) => `${gene} ${column}`),
    );
  });

describe('the values of known genes', () => {
  it('are read by Ensembl ID, whatever the order asked', async () => {
    atlas.answerSearches(TABLE);
    const rows = await settle(api.readGenes(createScope(), [SLC30A8, ALB], ['g', 'rnats']));
    expect([...rows.keys()].sort()).toEqual([ALB, SLC30A8]);
    expect(rows.get(SLC30A8)?.ensemblId).toBe(SLC30A8);
    expect(rows.get(SLC30A8)?.get('g')).toBe('SLC30A8');
    expect(rows.get(SLC30A8)?.get('rnats')).toBe('Tissue enriched');
    expect(rows.get(ALB)?.read('Gene')).toBe('ALB');
  });

  it('take no request for no genes', async () => {
    await expect(settle(api.readGenes(createScope(), [], ['g']))).resolves.toEqual(new Map());
    expect(atlas.requests).toHaveLength(0);
  });

  it('are kept: the same search is sent once', async () => {
    atlas.answerSearches(TABLE);
    await settle(api.readGenes(createScope(), [ALB], ['g']));
    await settle(api.readGenes(createScope(), [ALB], ['g']));
    expect(atlas.requests).toHaveLength(1);
    await settle(api.readGenes(createScope(), [ALB], ['g', 'chr']));
    expect(atlas.requests).toHaveLength(2);
  });

  it('are asked for once when a column is named twice', async () => {
    atlas.answerSearches(TABLE);
    await settle(api.readGenes(createScope(), [ALB], ['g', 'eg', 'g']));
    expect(readSearch(atlas.urls[0] ?? '').columns.sort()).toEqual(['eg', 'g']);
  });

  it('are asked for as uncompressed JSON', async () => {
    atlas.answerSearches(TABLE);
    await settle(api.readGenes(createScope(), [ALB], ['g']));
    const { searchParams } = new URL(atlas.urls[0] ?? '');
    expect(searchParams.get('format')).toBe('json');
    expect(searchParams.get('compress')).toBe('no');
  });
});

describe('a search in parts', () => {
  it('has at most 400 genes in each', async () => {
    atlas.answerSearches(TABLE);
    const ids = [...otherIds(400), CYP3A4];
    const rows = await settle(api.readGenes(createScope(), ids, ['g']));
    expect(atlas.urls.map((url) => readSearch(url).genes.length)).toEqual([400, 1]);
    expect(rows.get(CYP3A4)?.get('g')).toBe('CYP3A4');
  });

  it('asks for every gene and column once, in addresses of at most 8,000 bytes', async () => {
    atlas.answerSearches(TABLE);
    const known = [ALB, CEACAM5, CYP3A4, SLC30A8];
    const ids = [ALB, ...otherIds(450), CEACAM5, CYP3A4, ...otherIds(900).slice(450), SLC30A8];
    const columns = [...TEST_SNAPSHOT.columns.keys()];
    const scope = createScope({ totalMs: 120_000 });
    const rows = await settle(api.readGenes(scope, ids, columns));

    expect(Math.max(...atlas.urls.map(byteLength))).toBeLessThanOrEqual(MAX_BYTES);
    const asked = askedCells();
    expect(asked).toHaveLength(904 * 253);
    expect(new Set(asked).size).toBe(904 * 253);

    // Each cell of the captured rows comes back under its trimmed header.
    expect([...rows.keys()].sort()).toEqual([...known].sort());
    for (const captured of SEARCH_ROWS.filter(({ Gene: gene }) => gene !== 'OR4F5')) {
      const row = rows.get(String(captured.Ensembl));
      for (const [key, value] of Object.entries(captured)) {
        expect(row?.read(key.trim())).toEqual(value);
      }
    }
    expect(scope.notices).toEqual([]);
  });

  /** Seven hundred columns of 60 bytes each once they are percent-encoded. */
  const wide = new Map([
    ...TEST_SNAPSHOT.columns,
    ...Array.from({ length: 700 }, (_, index): [string, string[]] => [
      `Brain_sn_RNA_Midbrain–hindbrain_&_LAMP5+_${1000 + index}`,
      [`Wide ${index}`],
    ]),
  ]);
  const wideRow = (gene: string): SearchJsonRow => ({
    Gene: gene,
    Ensembl: GENE_IDS[gene as keyof typeof GENE_IDS],
    ...Object.fromEntries(
      Array.from({ length: 700 }, (_, index) => [`Wide ${index} `, `${gene} ${index}`]),
    ),
  });
  const wideTable = { columns: wide, rows: ['ALB', 'CYP3A4'].map(wideRow) };
  const wideColumns = [...wide.keys()].filter((id) => id.includes('&_LAMP5+_1'));
  const createWideScope = () => createScope({ snapshot: { columns: wide } });

  it('is split by its columns when it has few genes', async () => {
    atlas.answerSearches(wideTable);
    const rows = await settle(api.readGenes(createWideScope(), [ALB, CYP3A4], wideColumns));
    expect(atlas.requests.length).toBeGreaterThan(5);
    expect(Math.max(...atlas.urls.map(byteLength))).toBeLessThanOrEqual(MAX_BYTES);
    expect(new Set(askedCells()).size).toBe(1400);
    expect(askedCells()).toHaveLength(1400);
    expect(rows.get(CYP3A4)?.get('Brain_sn_RNA_Midbrain–hindbrain_&_LAMP5+_1699')).toBe(
      'CYP3A4 699',
    );
  });

  it('is joined by gene, not by position', async () => {
    const turned = { ...wideTable, rows: [...wideTable.rows].reverse() };
    atlas.on(SEARCH_URL, finds(wideTable), finds(turned));
    const rows = await settle(api.readGenes(createWideScope(), [ALB, CYP3A4], wideColumns));
    for (const [gene, id] of Object.entries({ ALB, CYP3A4 })) {
      const values = Array.from({ length: 700 }, (_, index) => rows.get(id)?.read(`Wide ${index}`));
      expect(values).toEqual(Array.from({ length: 700 }, (_, index) => `${gene} ${index}`));
    }
  });

  it.each<[what: string, SearchTable]>([
    ['lacks a gene', { ...wideTable, withoutGenes: [ALB] }],
    [
      'has another gene',
      { ...wideTable, rows: [wideRow('ALB'), { ...wideRow('CYP3A4'), Ensembl: SLC30A8 }] },
    ],
  ])('is not joined when one part %s', async (_what, other) => {
    // The second part finds SLC30A8 where the first found CYP3A4.
    const matches = { [`external_id:${ALB},${CYP3A4}`]: [ALB, CYP3A4, SLC30A8] };
    atlas.on(SEARCH_URL, finds({ ...wideTable, matches }), finds({ ...other, matches }));
    await expect(
      settleError(api.readGenes(createWideScope(), [ALB, CYP3A4], wideColumns)),
    ).resolves.toMatchObject({ data: { reason: 'upstream_changed' } });
  });

  it('repeats the other filters in every part', async () => {
    atlas.on(SEARCH_URL, sends('[]'));
    const filters = [
      clause('chromosome:1,2'),
      clause(`external_id:${otherIds(400).join(',')}`, 'genes'),
      clause(`gene_description:${'é'.repeat(300)}`, 'advanced_query'),
    ];
    await settle(api.searchGenes(createScope(), filters, ['g', 'rnats']));
    expect(atlas.requests.length).toBeGreaterThan(1);
    expect(Math.max(...atlas.urls.map(byteLength))).toBeLessThanOrEqual(MAX_BYTES);
    const searches = atlas.urls.map(readSearch);
    expect(searches.flatMap(({ genes }) => genes)).toEqual(otherIds(400));
    for (const { search } of searches) {
      expect(search.split(' AND ').sort()).toEqual([
        'chromosome:1,2',
        expect.stringMatching(/^external_id:ENSG/),
        `gene_description:${'é'.repeat(300)}`,
      ]);
    }
  });

  it('is refused before it is sent when its filters alone are too long', async () => {
    const filters = [clause(`gene_description:${'–'.repeat(980)}`, 'advanced_query')];
    await expect(
      settleError(api.searchGenes(createScope(), filters, ['g'])),
    ).resolves.toMatchObject({
      code: JsonRpcErrorCode.ValidationError,
      message: expect.stringContaining('longer search than the Human Protein Atlas accepts'),
      data: { reason: 'query_refused' },
    });
    await expect(
      settleError(api.countMatches(createScope(), filters[0] ?? clause(''))),
    ).resolves.toMatchObject({ data: { reason: 'query_refused' } });
    expect(atlas.requests).toHaveLength(0);
  });

  it('measures what a caller wrote for a gene ID', async () => {
    atlas.on(SEARCH_URL, sends('[]'));
    const long = clause(`external_id:${'A'.repeat(950)}`, 'advanced_query');
    await settle(api.searchGenes(createWideScope(), [long], wideColumns));
    expect(Math.max(...atlas.urls.map(byteLength))).toBeLessThanOrEqual(MAX_BYTES);

    const tooLong = clause(`external_id:${'–'.repeat(980)}`, 'advanced_query');
    await expect(
      settleError(api.searchGenes(createScope(), [tooLong], ['g'])),
    ).resolves.toMatchObject({ data: { reason: 'query_refused' } });
  });
});

describe('text sent to HPA', () => {
  it.each([
    'sc_brain_region_category_rna:LAMP5+ glycinergic inhibitory;Cell type enriched',
    'sc_brain_region_category_rna:Macrophages & Monocytes;Cell type enriched',
    'sc_brain_region_category_rna:Midbrain–hindbrain inhibitory neurons;Cell type enriched',
    'cell_type_category_rna:Müller glia;Cell type enriched,Group enriched',
    'gene_description:Mu\u0308ller', // The accent as a character of its own.
    'gene_description:5\u2019 “half” 100% #1 a/b?c=d',
  ])('arrives as it was written: %s', async (text) => {
    atlas.answerSearches({ ...TABLE, matches: { [text]: [SLC30A8] } });
    const rows = await settle(api.searchGenes(createScope(), [clause(text)], ['g']));
    expect(rows.map((row) => row.get('g'))).toEqual(['SLC30A8']);
    expect(atlas.urls[0]).not.toMatch(/[^\x21-\x7e]/);
  });

  it('holds columns with a plus, an ampersand, a dash, and an accent', async () => {
    atlas.answerSearches(TABLE);
    const columns = [
      'Brain_sn_RNA_LAMP5+_glycinergic_inhibitory',
      'Brain_sn_RNA_Macrophages_&_Monocytes',
      'Brain_sn_RNA_Midbrain–hindbrain_inhibitory_neurons',
      'sc_RNA_Müller_glia',
    ];
    const rows = await settle(api.readGenes(createScope(), [SLC30A8], columns));
    const row = rows.get(SLC30A8);
    expect(columns.map((column) => row?.get(column))).toEqual(['15.0', '1.3', '4.4', '0.0']);
    expect(atlas.urls[0]).toContain('LAMP5%2B_');
    expect(atlas.urls[0]).toContain('_%26_');
    expect(atlas.urls[0]).toContain('Midbrain%E2%80%93hindbrain');
    expect(atlas.urls[0]).toContain('M%C3%BCller');
  });

  it('joins filters with AND', async () => {
    const search = 'subcell_location:Plasma membrane AND chromosome:8';
    atlas.answerSearches({ ...TABLE, matches: { [search]: [SLC30A8, OR4F5] } });
    const filters = [clause('subcell_location:Plasma membrane'), clause('chromosome:8')];
    const rows = await settle(api.searchGenes(createScope(), filters, ['g']));
    // In HPA's order.
    expect(rows.map((row) => row.get('g'))).toEqual(['OR4F5', 'SLC30A8']);
  });
});

describe('columns HPA leaves out', () => {
  const warnings = (scope: ReturnType<typeof createScope>) =>
    (scope.ctx.log as MockContextLogger).calls.filter(({ level }) => level === 'warning');

  it('are not reported for a header that ends in a space', async () => {
    atlas.answerSearches(TABLE);
    const scope = createScope();
    const rows = await settle(api.readGenes(scope, [ALB], ['ct_APE_pituitary_gland']));
    expect(
      rows.get(ALB)?.read('Tissue Cell type Annotation (IH) - pituitary gland - cells in anterior'),
    ).toBeNull();
    expect(scope.notices).toEqual([]);
  });

  it('are named when one is gone, and read as no value', async () => {
    atlas.answerSearches({ ...TABLE, withoutHeaders: ['Chromosome'] });
    const scope = createScope();
    const rows = await settle(api.readGenes(scope, [ALB], ['g', 'chr', 'rnats']));
    expect(rows.get(ALB)?.get('chr')).toBeNull();
    expect(rows.get(ALB)?.get('rnats')).toBe('Tissue enriched');
    expect(scope.notices).toEqual([
      'The Human Protein Atlas no longer sends "Chromosome", so this answer lacks it.',
    ]);
    expect(warnings(scope)).toHaveLength(1);
  });

  it('are named when one of several headers of a column is gone', async () => {
    const header = 'Tissue Cell type Annotation (IH) - liver - hepatocytes';
    atlas.answerSearches({ ...TABLE, withoutHeaders: [header] });
    const scope = createScope();
    const rows = await settle(api.readGenes(scope, [CYP3A4], ['ct_APE_liver']));
    expect(rows.get(CYP3A4)?.read(header)).toBeNull();
    expect(scope.notices).toEqual([expect.stringContaining(`"${header}"`)]);
  });

  it('are left out of the request when the release has no such column', async () => {
    atlas.answerSearches(TABLE);
    const scope = createScope();
    const rows = await settle(api.readGenes(scope, [ALB], ['chr', 'gone']));
    expect(readSearch(atlas.urls[0] ?? '').columns).toEqual(['eg', 'chr']);
    expect(rows.get(ALB)?.get('gone')).toBeNull();
    expect(rows.get(ALB)?.get('chr')).toBe('4');
    expect(scope.notices).toEqual([expect.stringContaining('"gone"')]);
  });

  it('are reported once in one answer', async () => {
    atlas.answerSearches({ ...TABLE, withoutHeaders: ['Chromosome'] });
    const scope = createScope();
    await settle(api.readGenes(scope, [ALB], ['chr', 'rnats']));
    await settle(api.readGenes(scope, [CYP3A4], ['chr', 'rnats']));
    expect(scope.notices).toHaveLength(1);
  });

  it.each<[what: string, columns: string[], withoutHeaders: string[]]>([
    ['the only one', ['chr'], ['Chromosome']],
    ['all of them', ['g', 'chr', 'rnats'], ['Chromosome', 'RNA tissue specificity']],
    ['one the release lacks', ['g', 'gone'], []],
  ])('are a change of HPA when %s is gone', async (_what, columns, withoutHeaders) => {
    atlas.answerSearches({ ...TABLE, withoutHeaders });
    await expect(settleError(api.readGenes(createScope(), [ALB], columns))).resolves.toMatchObject({
      code: JsonRpcErrorCode.SerializationError,
      data: { reason: 'upstream_changed' },
    });
  });

  it('can not be told from an answer without rows', async () => {
    atlas.answerSearches({ ...TABLE, withoutHeaders: ['Chromosome'] });
    const scope = createScope();
    await expect(settle(api.readGenes(scope, otherIds(1), ['chr']))).resolves.toEqual(new Map());
    expect(scope.notices).toEqual([]);
  });

  it('are a change of HPA when rows come without the ID', async () => {
    atlas.answerSearches({ ...TABLE, withoutHeaders: ['Ensembl'] });
    await expect(
      settleError(api.readGenes(createScope(), [ALB], ['g', 'chr'])),
    ).resolves.toMatchObject({ data: { reason: 'upstream_changed' } });
  });

  it('are an error of this server when they were never asked for', async () => {
    atlas.answerSearches(TABLE);
    const rows = await settle(api.readGenes(createScope(), [CYP3A4], ['g', 'ct_APE_liver']));
    const row = rows.get(CYP3A4);
    expect(() => row?.get('chr')).toThrow('not requested');
    expect(() => row?.read('Chromosome')).toThrow('not requested');
    // It stands for three headers, so there is no one value.
    expect(() => row?.get('ct_APE_liver')).toThrow('3 headers');
  });
});

describe('a gene HPA leaves out', () => {
  it('is missing from the rows, and the release is checked once', async () => {
    atlas.answerSearches({ ...TABLE, withoutGenes: [CEACAM5, CYP3A4] });
    const scope = createScope();
    const rows = await settle(api.readGenes(scope, [ALB, CEACAM5, CYP3A4], ['g']));
    expect([...rows.keys()]).toEqual([ALB]);
    expect(scope.confirmRelease).toHaveBeenCalledOnce();
  });

  it('ends the call when HPA has moved to another release', async () => {
    atlas.answerSearches({ ...TABLE, withoutGenes: [ALB] });
    const moved = new Error('HPA moved.');
    const scope = createScope({ confirmRelease: () => Promise.reject(moved) });
    expect(await settleError(api.readGenes(scope, [ALB], ['g']))).toBe(moved);
  });

  it('says nothing about the release when the release never had it', async () => {
    atlas.answerSearches(TABLE);
    const scope = createScope();
    await settle(api.readGenes(scope, [ALB, ...otherIds(1)], ['g']));
    expect(scope.confirmRelease).not.toHaveBeenCalled();
  });
});

describe('a search HPA refuses', () => {
  const own = [clause('subcell_location:Vesicles')];
  const callers = [...own, clause('gene_description:a b', 'advanced_query')];

  it('is a change of HPA when this server wrote all of it', async () => {
    atlas.on(SEARCH_URL, fails(400));
    await expect(settleError(api.searchGenes(createScope(), own, ['g']))).resolves.toMatchObject({
      data: { reason: 'upstream_changed', status: 400 },
    });
  });

  it('is for the caller to change when they wrote part of it', async () => {
    atlas.on(SEARCH_URL, fails(400));
    const refused = {
      code: JsonRpcErrorCode.ValidationError,
      message: expect.stringContaining('advanced_query'),
      data: { reason: 'query_refused' },
    };
    await expect(
      settleError(api.searchGenes(createScope(), callers, ['g'])),
    ).resolves.toMatchObject(refused);
    await expect(
      settleError(api.countMatches(createScope(), callers[1] ?? clause(''))),
    ).resolves.toMatchObject(refused);
  });

  it.each([503, 414])('is not their fault with HTTP %i', async (status) => {
    atlas.on(SEARCH_URL, fails(status));
    await expect(
      settleError(api.searchGenes(createScope(), callers, ['g'])),
    ).resolves.not.toMatchObject({ data: { reason: 'query_refused' } });
  });
});

describe('a search for every gene', () => {
  const everyGene: SearchTable = { ...TABLE, matches: { '': Object.values(GENE_IDS) } };

  it('is one without filters', async () => {
    atlas.answerSearches(everyGene);
    const rows = await settle(api.searchGenes(createScope(), [], ['g']));
    expect(rows.map((row) => row.get('g'))).toEqual([
      'ALB',
      'CEACAM5',
      'CYP3A4',
      'OR4F5',
      'SLC30A8',
    ]);
  });

  it('goes on after the caller ran out of time, for the next call to find', async () => {
    atlas.on(SEARCH_URL, delayed(18_000, finds(everyGene)));
    await expect(
      settleError(api.searchGenes(createScope({ totalMs: 5000 }), [], ['g'])),
    ).resolves.toMatchObject({ data: { reason: 'deadline_exceeded' } });
    await vi.advanceTimersByTimeAsync(13_000);
    await expect(settle(api.searchGenes(createScope(), [], ['g']))).resolves.toHaveLength(5);
    expect(atlas.requests).toHaveLength(1);
  });

  it('is waited for longer than another search', async () => {
    atlas.on(
      SEARCH_URL,
      delayed(30_000, finds({ ...everyGene, matches: { '': [ALB], a: [ALB] } })),
    );
    await expect(settle(api.searchGenes(createScope(), [], ['g']))).resolves.toHaveLength(1);
    expect(atlas.requests).toHaveLength(1);
    await settleError(api.searchGenes(createScope(), [clause('a')], ['g']));
    expect(atlas.requests).toHaveLength(3);
  });
});

describe('one request', () => {
  const ids = [...BUNDLED_SNAPSHOT.genes.keys()];

  it('has room for one gene and few columns, not for every column', () => {
    expect(api.fitsOneRequest(ids.slice(0, 1), ['g', 'rnats'])).toBe(true);
    expect(api.fitsOneRequest(ids.slice(0, 1), [...BUNDLED_SNAPSHOT.columns.keys()])).toBe(false);
  });

  it('has room for at most 400 genes', () => {
    expect(api.fitsOneRequest(ids.slice(0, 400), ['g'])).toBe(true);
    expect(api.fitsOneRequest(ids.slice(0, 401), ['g'])).toBe(false);
  });
});

describe('a count of matches', () => {
  it('is read without the rows, and kept', async () => {
    const text = 'subcell_location:Vesicles';
    atlas.answerSearches({ ...TABLE, matches: { [text]: [ALB, SLC30A8] } });
    const ctx = createMockContext();
    await expect(settle(api.countMatches(createScope({ ctx }), clause(text)))).resolves.toBe(2);
    await expect(settle(api.countMatches(createScope({ ctx }), clause(text)))).resolves.toBe(2);
    expect(atlas.requests.map(({ method }) => method)).toEqual(['HEAD']);
  });

  it('is 0 when nothing matches', async () => {
    atlas.answerSearches({ ...TABLE, matches: { a: [] } });
    await expect(settle(api.countMatches(createScope(), clause('a')))).resolves.toBe(0);
  });
});
