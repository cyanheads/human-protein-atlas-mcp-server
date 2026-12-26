/**
 * @fileoverview Tests for `hpa_search_disease_proteins`: which comparison answers a
 * question, what the notice says of genes it leaves out, and why nothing was found.
 * @module tests/tools/search-disease-proteins.test
 */

import { join } from 'node:path';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { beforeEach, describe, expect, it } from 'vitest';
import { buildIndexFile } from '@/services/index/index-file.js';
import { BUNDLED_SNAPSHOT } from '../helpers/bundled-snapshot.js';
import { settle, until } from '../helpers/clock.js';
import { downloadOf } from '../helpers/data-files.js';
import { fails, hangs } from '../helpers/fake-atlas.js';
import { PLASMA_GENES, PLASMA_TSV } from '../helpers/plasma-rows.js';
import { GENE_TABLE_URL } from '../helpers/release-pages.js';
import { expectSameSurfaces } from '../helpers/surfaces.js';
import {
  advanceUntil,
  answered,
  HPA_CREDIT,
  RELEASE_LINE,
  type ToolAnswer,
  useTool,
} from '../helpers/tool-bench.js';

const load = async () =>
  (await import('@/mcp-server/tools/definitions/search-disease-proteins.tool.js'))
    .searchDiseaseProteinsTool;
type Answer = ToolAnswer<Awaited<ReturnType<typeof load>>>;

const FILE = 'blood_pea_disease_de';
const FILE_URL = `https://www.proteinatlas.org/download/tsv/${FILE}.tsv.zip`;
const [PINX1_A, PINX1_B] = PLASMA_GENES.PINX1;

const PLASMA_CREDIT = `${HPA_CREDIT} Plasma disease profiles: Álvez MB et al., Science 2025, doi:10.1126/science.adx2678.`;
const SORTED_BY =
  'platform and panel (Olink Explore 1536, Olink Explore HT, other Olink, SomaScan), then absolute log2 fold change, largest first, then adjusted p';

/** Each row as its gene, assay, and fold change. */
const brief = ({ data }: Answer) =>
  data.rows.map((row) => `${row.symbol} ${row.assay_id} ${row.log2_fold_change}`);

const OVARIAN_OTHERS = [
  'PAEP OID20925 3.082',
  'MUC16 OID21378 1.901',
  'HAGH OID21459 0.98',
  'GFAP OID21247 -0.237',
  'MUC16 OID43999 2.453',
  'PAEP OID44067 1.909',
  'HAGH OID43789 -0.425',
  'GAA seq.9385.4 1.677',
  'IDH1 seq.18338.26 1.603',
  'MUC16 seq.15565.102 1.469',
];

describe('with the profiles loaded', () => {
  const bench = useTool(load);
  beforeEach(() => bench.readFiles([FILE, PLASMA_TSV]));

  describe('proteins of a disease', () => {
    it('are ranked by fold change, with what each comparison holds', async () => {
      const answer = await bench.call({ disease: 'ovarian cancer', limit: 2 });
      expect(answer.data).toEqual({
        rows: [
          {
            symbol: 'PAEP',
            ensembl_id: 'ENSG00000122133',
            uniprot: ['P09466'],
            description: 'Progestagen associated endometrial protein',
            disease: 'Ovarian cancer',
            disease_class: 'Cancer',
            control: 'healthy',
            platform: 'olink',
            panel: 'Explore 1536',
            assay_id: 'OID20925',
            log2_fold_change: 4.024,
            adjusted_p: 2.63e-53,
            adjusted_p_text: '2.63E-53',
            model_importance: 12,
            model_selected_in: 63,
            model_runs: 100,
            page_url: 'https://v26.proteinatlas.org/ENSG00000122133-PAEP/blood',
          },
          {
            symbol: 'MUC16',
            ensembl_id: 'ENSG00000181143',
            uniprot: ['Q8WXI7'],
            description: 'Mucin 16, cell surface associated',
            disease: 'Ovarian cancer',
            disease_class: 'Cancer',
            control: 'healthy',
            platform: 'olink',
            panel: 'Explore 1536',
            assay_id: 'OID21378',
            log2_fold_change: 3.085,
            adjusted_p: 3.93e-31,
            adjusted_p_text: '3.93E-31',
            model_importance: 10.2,
            model_selected_in: 55,
            model_runs: 100,
            page_url: 'https://v26.proteinatlas.org/ENSG00000181143-MUC16/blood',
          },
        ],
        groups: [{ control: 'healthy', platform: 'olink', panel: 'Explore 1536', total: 3 }],
        total: 3,
        next_offset: 2,
        applied_control: 'healthy',
        deferred: [],
        candidates: [],
        not_found: [],
        release: RELEASE_LINE,
        credit: PLASMA_CREDIT,
        applied_filters: 'disease "Ovarian cancer"; control healthy; adjusted p at most 0.05',
        sorted_by: SORTED_BY,
        notice:
          'control was not given, so these rows compare with healthy people. Healthy controls cover 5 Olink assays. Against all other diseases, 10 assays pass; repeat with control all_other.',
      });
      expect(bench.atlas.requests).toEqual([]);
      expectSameSurfaces(answer);
    });

    it('have a row for every assay at p 1, a fold change and a run count of zero included', async () => {
      const answer = await bench.call({
        disease: 'Type 2 diabetes',
        control: 'healthy',
        max_adjusted_p: 1,
      });
      expect(answer.data.rows).toMatchObject([
        {
          symbol: 'CRHR1',
          panel: 'Explore 1536',
          log2_fold_change: 0,
          adjusted_p: 1,
          adjusted_p_text: '10.00E-1',
          model_selected_in: 0,
          model_runs: 100,
        },
      ]);
      // HPA published no importance, which isn't one of zero.
      expect(answer.data.rows[0]).not.toHaveProperty('model_importance');
      expect(answer.data.notice).toBeUndefined();
      expectSameSurfaces(answer);
    });

    it('report Olink panel and per-assay model_runs across Explore 1536, Explore HT, and SomaScan', async () => {
      const answer = await bench.call({
        disease: 'Ovarian cancer',
        genes: ['MUC16'],
        control: 'all_other',
      });
      expect(answer.data.rows).toMatchObject([
        {
          symbol: 'MUC16',
          platform: 'olink',
          panel: 'Explore 1536',
          assay_id: 'OID21378',
          model_importance: 13.9,
          model_selected_in: 48,
          model_runs: 100,
        },
        {
          symbol: 'MUC16',
          platform: 'olink',
          panel: 'Explore HT',
          assay_id: 'OID43999',
          model_importance: 96.6,
          model_selected_in: 10,
          model_runs: 10,
        },
        {
          symbol: 'MUC16',
          platform: 'somascan',
          assay_id: 'seq.15565.102',
          model_importance: 34.4,
          model_selected_in: 6,
          model_runs: 10,
        },
      ]);
      expect(answer.data.rows[2]).not.toHaveProperty('panel');
      expect(answer.data.groups).toEqual([
        { control: 'all_other', platform: 'olink', panel: 'Explore 1536', total: 1 },
        { control: 'all_other', platform: 'olink', panel: 'Explore HT', total: 1 },
        { control: 'all_other', platform: 'somascan', total: 1 },
      ]);
      expect(answer.text).not.toContain('of 100');
      expect(answer.text).toContain('| Panel |');
      expect(answer.text).toContain('| Chosen in runs | Model runs |');
      expectSameSurfaces(answer);
    });

    it('keep the p of HPA where a number has lost its digits', async () => {
      const answer = await bench.call({ disease: 'glioma', control: 'all_other', limit: 1 });
      expect(answer.data.rows[0]).toMatchObject({ symbol: 'GFAP', adjusted_p_text: '10.02E-321' });
      expect(answer.data.rows[0]?.adjusted_p).toBeGreaterThan(0);
      expect(answer.data.rows[0]?.adjusted_p).toBeLessThan(1e-300);
    });

    it('can be kept by the way they changed', async () => {
      const input = { disease: 'ovarian cancer', control: 'all_other' as const };
      const up = await bench.call({ ...input, direction: 'up' });
      const down = await bench.call({ ...input, direction: 'down' });
      expect(brief(up)).toEqual(OVARIAN_OTHERS.filter((row) => !row.includes('-')));
      expect(brief(down)).toEqual(['GFAP OID21247 -0.237', 'HAGH OID43789 -0.425']);
      expect(down.data).toMatchObject({
        applied_filters:
          'disease "Ovarian cancer"; control all_other; direction down; adjusted p at most 0.05',
      });
    });
  });

  describe('diseases of a gene', () => {
    it('carry the names it was asked by', async () => {
      const answer = await bench.call({
        genes: ['P14136', 'gfap'],
        control: 'all_other',
        disease: 'glioma',
      });
      expect(answer.data.rows).toMatchObject([
        { symbol: 'GFAP', inputs: ['P14136', 'gfap'], disease: 'Glioma', log2_fold_change: 3.624 },
      ]);
      expect(answer.data).toMatchObject({
        applied_filters:
          'disease "Glioma"; genes (1 resolved); control all_other; adjusted p at most 0.05',
      });
      expect(answer.data.notice).toBeUndefined();
      expectSameSurfaces(answer);
    });

    it('are searched over all conditions when none is named', async () => {
      const answer = await bench.call({ genes: ['CRHR1'], control: 'all_other' });
      expect(answer.data.rows.map(({ disease }) => disease)).toEqual([
        'Tuberculosis',
        'Acute COVID',
        'Psoriatic arthritis',
        'Psoriasis',
        'Amyotrophic Lateral Sclerosis',
        'Pregnancy',
        'Vasculitis',
      ]);
      expect(answer.data.rows[5]?.disease_class).toBe('Healthy');
    });

    it('have a row for each assay of the gene', async () => {
      const answer = await bench.call({
        genes: ['VEGFA'],
        disease: 'vasculitis',
        platform: 'somascan',
        max_adjusted_p: 1,
      });
      expect(answer.data.total).toBe(6);
      expect(new Set(answer.data.rows.map(({ assay_id }) => assay_id)).size).toBe(6);
    });
  });

  describe('a control that was not given', () => {
    it.each([
      [
        'is all other diseases on SomaScan',
        { disease: 'ovarian cancer', platform: 'somascan' },
        3,
        'control was not given. SomaScan was compared only with all other diseases, so these rows compare with all other diseases.',
      ],
      [
        'is all other diseases for a disease without healthy controls',
        { disease: "Parkinson's disease" },
        3,
        "control was not given. HPA has no healthy comparison for Parkinson's disease, so these rows compare with all other diseases.",
      ],
      [
        'is all other diseases for one of those on Olink alone',
        { disease: "Parkinson's disease", platform: 'olink' },
        1,
        "control was not given. HPA has no healthy comparison for Parkinson's disease, so these rows compare with all other diseases.",
      ],
      [
        'is all other diseases for a gene no healthy person was measured for',
        { genes: ['ALB'] },
        1,
        'control was not given. HPA has no healthy comparison for ALB, so these rows compare with all other diseases.',
      ],
    ] as const)('%s', async (_, input, total, notice) => {
      const { data } = await bench.call({ ...input, ...('genes' in input && { genes: ['ALB'] }) });
      expect(data).toMatchObject({ applied_control: 'all_other', total, notice });
      expect(data.rows.every(({ control }) => control === 'all_other')).toBe(true);
    });

    it('is healthy when one of the genes has it, and names the others', async () => {
      const { data } = await bench.call({ disease: 'ovarian cancer', genes: ['MUC16', 'ALB'] });
      expect(data).toMatchObject({ applied_control: 'healthy', total: 1 });
      expect(data.notice).toBe(
        'control was not given, so these rows compare with healthy people. Against all other diseases, 3 rows pass; repeat with control all_other. ALB has no healthy comparison; repeat with control all_other.',
      );
    });

    it('does not depend on direction or p, which the notice counts with', async () => {
      const { data } = await bench.call({ disease: 'ovarian cancer', direction: 'down' });
      expect(data).toMatchObject({ applied_control: 'healthy', total: 0 });
      expect(data.notice).toBe(
        'control was not given, so these rows compare with healthy people. Healthy controls cover 5 Olink assays. Against all other diseases, 2 assays pass; repeat with control all_other. 5 assays were measured in Ovarian cancer against healthy controls; none went down at adjusted p 0.05. 3 rows went up: repeat with direction up.',
      );
    });

    it('leaves the other comparison out when nothing passes in it either', async () => {
      const { data } = await bench.call({ disease: 'ovarian cancer', max_adjusted_p: 1e-80 });
      expect(data.notice).toBe(
        'control was not given, so these rows compare with healthy people. Healthy controls cover 5 Olink assays. 5 assays were measured in Ovarian cancer against healthy controls; none passed adjusted p 1e-80. The closest was HAGH at 6.07e-72.',
      );
    });
  });

  describe('a gene without a row', () => {
    it('has the reason beside the genes that have one, a sentence for each', async () => {
      const answer = await bench.call({
        disease: 'ovarian cancer',
        control: 'healthy',
        genes: ['OR4F5', 'MUC16', 'ALB', 'CRHR1', 'GFAP', 'CDH15'],
      });
      expect(brief(answer)).toEqual(['MUC16 OID21378 3.085']);
      expect(answer.data.notice).toBe(
        'OR4F5 was not measured in these plasma profiles. CDH15 was not measured for Ovarian cancer; repeat without disease to see where it was. ALB has no healthy comparison; repeat with control all_other. CRHR1 and GFAP were measured in this comparison, and no row passed adjusted p 0.05.',
      );
      expectSameSurfaces(answer);
    });

    it('for a platform is told where to look', async () => {
      const { data } = await bench.call({
        platform: 'somascan',
        control: 'all_other',
        genes: ['GAA', 'CRHR1', 'CDH15'],
      });
      expect(data.total).toBe(1);
      expect(data.notice).toBe(
        'CRHR1 and CDH15 were not measured on SomaScan; repeat without platform to see where they were.',
      );
    });

    it('for a disease and a platform is told to leave out either', async () => {
      const { data } = await bench.call({
        disease: 'ovarian cancer',
        platform: 'somascan',
        control: 'all_other',
        genes: ['GAA', 'CRHR1'],
      });
      expect(data.notice).toBe(
        'CRHR1 was not measured on SomaScan for Ovarian cancer; repeat without platform or disease to see where it was.',
      );
    });

    it('in one direction is not said to be unmeasured', async () => {
      const { data } = await bench.call({
        disease: 'ovarian cancer',
        control: 'class',
        direction: 'up',
        genes: ['MUC16', 'GFAP', 'CRHR1'],
      });
      expect(data.total).toBe(1);
      expect(data.notice).toBe(
        'GFAP and CRHR1 were measured in this comparison, and no row passed adjusted p 0.05 with direction up.',
      );
    });
  });

  describe('two genes of one symbol', () => {
    it('are told apart where neither has a row', async () => {
      const answer = await bench.call({
        disease: 'ovarian cancer',
        genes: [PINX1_A, PINX1_B],
      });
      expect(answer.data.notice).toBe(
        `control was not given. HPA has no healthy comparison for PINX1 (${PINX1_A}) and PINX1 (${PINX1_B}), so these rows compare with all other diseases. PINX1 (${PINX1_A}) and PINX1 (${PINX1_B}) were measured in Ovarian cancer against all other diseases; none passed adjusted p 0.05. The closest was PINX1 (${PINX1_A}) at 0.594.`,
      );
      expectSameSurfaces(answer);
    });

    it('are told apart beside a gene that has a row, which keeps its plain symbol', async () => {
      const { data } = await bench.call({
        disease: 'ovarian cancer',
        control: 'all_other',
        genes: ['GAA', PINX1_A, PINX1_B, 'ALB'],
      });
      expect(data.notice).toBe(
        `PINX1 (${PINX1_A}), PINX1 (${PINX1_B}), and ALB were measured in this comparison, and no row passed adjusted p 0.05.`,
      );
    });

    it('have a row each where the assay they share passes', async () => {
      const answer = await bench.call({ genes: [PINX1_A, PINX1_B], control: 'all_other' });
      expect(answer.data.rows).toMatchObject([
        { symbol: 'PINX1', ensembl_id: PINX1_A, uniprot: ['Q96BK5'], assay_id: 'seq.29930.25' },
        { symbol: 'PINX1', ensembl_id: PINX1_B, uniprot: [], assay_id: 'seq.29930.25' },
      ]);
      expect(answer.data.total).toBe(2);
      expectSameSurfaces(answer);
    });

    it('asked for by the symbol are offered, not guessed', async () => {
      const answer = await bench.call({ genes: ['PINX1'], disease: 'ovarian cancer' });
      expect(answer.data).toMatchObject({
        rows: [],
        candidates: [
          { input: 'PINX1', matches: [{ ensembl_id: PINX1_A }, { ensembl_id: PINX1_B }] },
        ],
      });
      expect(answer.data.notice).toBe(
        '"PINX1" names 2 genes; pass one of the Ensembl IDs in candidates. No entry in genes leads to one gene, so nothing matches.',
      );
      expectSameSurfaces(answer);
    });
  });

  describe('nothing found', () => {
    it.each([
      [
        'for a gene never measured',
        { genes: ['OR4F5'] },
        'OR4F5 was not measured in these plasma profiles.',
      ],
      [
        'for a gene measured everywhere, with the closest disease',
        { genes: ['CRHR1'], control: 'healthy' as const },
        'CRHR1 was measured in 59 diseases against healthy controls; none passed adjusted p 0.05. The closest was Myeloma at 0.0795.',
      ],
      [
        'for several genes, with the closest of them and its disease',
        { genes: ['CRHR1', 'GFAP'], control: 'healthy' as const, max_adjusted_p: 0 },
        'CRHR1 and GFAP were measured in 59 diseases against healthy controls; none passed adjusted p 0. The closest was GFAP in Glioma at 3.1e-47.',
      ],
      [
        'for one gene in one disease',
        { genes: ['CRHR1'], disease: 'myeloma', control: 'healthy' as const },
        'CRHR1 was measured in Myeloma against healthy controls; none passed adjusted p 0.05. The closest was 0.0795.',
      ],
      [
        'under a comparison the disease does not have',
        { disease: "Parkinson's disease", control: 'healthy' as const },
        "HPA has no healthy comparison for Parkinson's disease. Repeat with control all_other.",
      ],
      [
        'under its class, which it does not have either',
        { disease: 'vasculitis', control: 'class' as const, genes: ['GFAP'] },
        'HPA has no class comparison for Vasculitis. Repeat with control all_other.',
      ],
      [
        'under healthy people on SomaScan',
        { disease: 'ovarian cancer', platform: 'somascan' as const, control: 'healthy' as const },
        'SomaScan was compared only with all other diseases. Repeat with control all_other.',
      ],
      [
        'on a platform the disease was not profiled on',
        { disease: 'myeloma', platform: 'somascan' as const },
        'HPA did not profile Myeloma on SomaScan. Repeat with platform any.',
      ],
      [
        'in one direction, with how many rows went the other way',
        {
          disease: 'ovarian cancer',
          control: 'all_other' as const,
          genes: ['MUC16', 'PAEP'],
          direction: 'down' as const,
        },
        'MUC16 and PAEP were measured in Ovarian cancer against all other diseases; none went down at adjusted p 0.05. 5 rows went up: repeat with direction up.',
      ],
      [
        'in one direction, with the one row that went the other way',
        {
          disease: 'ovarian cancer',
          control: 'class' as const,
          genes: ['GFAP'],
          direction: 'up' as const,
        },
        'GFAP was measured in Ovarian cancer against other diseases of its class; none went up at adjusted p 0.05. 1 row went down: repeat with direction down.',
      ],
      [
        'in either direction, with the change of the closest row',
        {
          disease: 'myeloma',
          control: 'healthy' as const,
          genes: ['CRHR1'],
          direction: 'up' as const,
        },
        'CRHR1 was measured in Myeloma against healthy controls; none went up at adjusted p 0.05. The closest was 0.0795, with log2 fold change -0.352.',
      ],
    ])('%s', async (_, input, notice) => {
      const answer = await bench.call(input);
      expect(answer.data).toMatchObject({ rows: [], groups: [], total: 0, notice });
      expect(answer.data.next_offset).toBeUndefined();
      expect(answer.data.credit).toBe(PLASMA_CREDIT);
      expectSameSurfaces(answer);
    });

    it('for names that lead to no gene is never an answer about every gene', async () => {
      const answer = await bench.call({ genes: ['XIST'], disease: 'ovarian cancer' });
      expect(answer.data).toMatchObject({
        rows: [],
        total: 0,
        not_found: [{ input: 'XIST' }],
        applied_filters:
          'disease "Ovarian cancer"; genes (0 resolved); control all_other; adjusted p at most 0.05',
      });
      expect(answer.data.notice).toBe(
        'HPA holds protein-coding genes only and lists none under "XIST". Pass the gene symbol if you know it. To search gene names and descriptions, use hpa_search_genes with query. No entry in genes leads to one gene, so nothing matches.',
      );
      expectSameSurfaces(answer);
    });
  });

  describe('pages', () => {
    const input = { disease: 'ovarian cancer', control: 'all_other' as const };

    it.each([1, 3, 4, 7])(
      'of %i start at the next row, through both Olink panels and SomaScan',
      async (limit) => {
        const seen: string[] = [];
        for (let offset: number | undefined = 0; offset !== undefined; ) {
          const page: Answer = await bench.call({ ...input, limit, offset });
          expect(page.data.total).toBe(10);
          expect(page.data.groups).toEqual([
            { control: 'all_other', platform: 'olink', panel: 'Explore 1536', total: 4 },
            { control: 'all_other', platform: 'olink', panel: 'Explore HT', total: 3 },
            { control: 'all_other', platform: 'somascan', total: 3 },
          ]);
          seen.push(...brief(page));
          offset = page.data.next_offset;
        }
        expect(seen).toEqual(OVARIAN_OTHERS);
      },
    );

    it('that end before later groups say where each starts', async () => {
      const both =
        'Later groups follow: 3 Olink Explore HT rows (pass offset 4) and 3 SomaScan rows (pass platform somascan).';
      expect((await bench.call({ ...input, limit: 2 })).data.notice).toBe(both);
      expect((await bench.call({ ...input, limit: 4 })).data.notice).toBe(both);

      const somascanOnly = '3 SomaScan rows follow. Pass platform somascan to start there.';
      expect((await bench.call({ ...input, limit: 7 })).data.notice).toBe(somascanOnly);
      expect((await bench.call({ ...input, limit: 2, offset: 4 })).data.notice).toBe(somascanOnly);
      expect((await bench.call({ ...input, limit: 3, offset: 2 })).data.notice).toBe(somascanOnly);

      const exploreHtOnly = '3 Olink Explore HT rows follow. Pass offset 4 to start there.';
      expect((await bench.call({ ...input, platform: 'olink', limit: 2 })).data.notice).toBe(
        exploreHtOnly,
      );
    });

    it('that cross from Explore HT to SomaScan rows need not', async () => {
      const answer = await bench.call({ ...input, limit: 4, offset: 5 });
      expect(brief(answer)).toEqual(OVARIAN_OTHERS.slice(5, 9));
      expect(answer.data.next_offset).toBe(9);
      expect(answer.data.notice).toBeUndefined();
      expectSameSurfaces(answer);
    });

    it('that end before a single row say so of one', async () => {
      const { data } = await bench.call({
        disease: "Parkinson's disease",
        control: 'all_other',
        genes: ['MUC16'],
        limit: 1,
      });
      expect(data.notice).toBe('1 SomaScan row follows. Pass platform somascan to start there.');
    });

    it('past the end are empty, and say how many rows there are', async () => {
      const answer = await bench.call({ ...input, offset: 10 });
      expect(answer.data).toMatchObject({
        rows: [],
        total: 10,
        notice: 'offset 10 is past the end: the total is 10.',
      });
      expect(answer.data.next_offset).toBeUndefined();
      expectSameSurfaces(answer);
    });
  });

  describe('max_adjusted_p', () => {
    const input = { disease: 'ovarian cancer', control: 'healthy' as const };

    it.each([
      // The row at exactly this p stays.
      ['3.93E-31', 3, '3.93e-31'],
      ['1e-40', 2, '1e-40'],
      [' 0.05 ', 3, '0.05'],
      [1, 5, '1'],
      [0, 0, '0'],
    ])('%s keeps %i rows', async (max_adjusted_p, total, applied) => {
      const { data } = await bench.call({ ...input, max_adjusted_p });
      expect(data).toMatchObject({
        total,
        applied_filters: `disease "Ovarian cancer"; control healthy; adjusted p at most ${applied}`,
      });
    });

    it.each([-0.1, 1.01, 'p < 0.05'])('%s is refused with the range', async (max_adjusted_p) => {
      const failure = await bench.fail({ ...input, max_adjusted_p });
      expect(failure.code).toBe(JsonRpcErrorCode.InvalidParams);
      expect(failure.text).toMatch(/max_adjusted_p/);
    });
  });

  describe('a disease', () => {
    it.each([
      ['Parkinson’s Disease', "Parkinson's disease"],
      ['Sjo\u0308grens syndrome', 'Sjögrens syndrome'],
      ['Alcohol–related liver disease', 'Alcohol-related liver disease'],
      ['NAFLD', 'MASLD'],
      ['MASH', 'Nonalcoholic steatohepatitis'],
      ['HCC', 'Hepatocellular cancer'],
    ])('typed as %s is %s', async (disease, name) => {
      const { data } = await bench.call({ disease, max_adjusted_p: 1 });
      expect(data.rows.length).toBeGreaterThan(0);
      expect(new Set(data.rows.map((row) => row.disease))).toEqual(new Set([name]));
      expect(data).toMatchObject({
        applied_filters: expect.stringContaining(`disease "${name}"; `),
      });
    });

    it.each([
      ["Alzheimer's disease", [], ''],
      ['Alzheimer’s disease', [], ''],
      [
        'liver cancer',
        ['Hepatocellular cancer'],
        ' Hepatocellular cancer is the one liver cancer HPA holds here.',
      ],
      ['ovary cancer', ['Ovarian cancer'], ' Did you mean Ovarian cancer?'],
    ])('HPA did not profile is unknown: %s', async (disease, nearest, offer) => {
      const failure = await bench.fail({ disease });
      expect(failure).toMatchObject({
        code: JsonRpcErrorCode.ValidationError,
        reason: 'unknown_name',
        message: `${disease} is not among the 72 conditions HPA profiled. This says nothing about whether plasma proteins change in it.${offer} hpa_list_reference lists the conditions under topic diseases.`,
        data: { field: 'disease', value: disease, topic: 'diseases', nearest },
        recovery:
          'Call hpa_list_reference with the topic named in this error, pass one of its values, and repeat the call.',
      });
      expect(failure.text).toContain('This says nothing about whether plasma proteins change');
    });
  });

  describe('the input', () => {
    it.each([
      {},
      { disease: ' ', genes: ['', ' '] },
      { genes: '', control: 'healthy', platform: 'olink' },
    ])('without a disease or a gene is refused: %j', async (input) => {
      expect(await bench.fail(input)).toMatchObject({
        code: JsonRpcErrorCode.ValidationError,
        reason: 'no_subject',
        message: 'Neither disease nor genes was given.',
        recovery:
          'Pass disease, genes, or both. hpa_list_reference with topic diseases lists the 72 conditions.',
      });
    });

    it('takes a pasted gene list and choices in any spelling', async () => {
      const answer = await bench.call({
        genes: ' muc16,\n“PAEP”\r\nP14136 ,, ' as never,
        disease: ' Ovarian  cancer ',
        control: 'All other' as never,
        platform: 'Olink' as never,
        limit: '2' as never,
        offset: '' as never,
      });
      expect(answer.data).toMatchObject({
        total: 5,
        next_offset: 2,
        not_found: [],
        applied_filters:
          'disease "Ovarian cancer"; genes (3 resolved); control all_other; platform olink; adjusted p at most 0.05',
      });
    });

    it('takes 100 genes and defers the 101st', async () => {
      const genes = [...BUNDLED_SNAPSHOT.genes.keys()].slice(0, 101);
      const { data } = await bench.call({ genes: genes.slice(0, 100) });
      expect(data).toMatchObject({
        total: 0,
        deferred: [],
        applied_filters: expect.stringContaining('genes (100 resolved)'),
      });
      const over = await bench.call({ genes });
      expect(over.data).toMatchObject({
        deferred: genes.slice(100),
        applied_filters: expect.stringContaining('genes (100 resolved)'),
      });
    });

    it.each([
      { control: 'placebo' },
      { platform: 'maldi' },
      { direction: 'sideways' },
      { sort: 'random' },
      { min_platforms: 1 },
      { min_platforms: 4 },
      { min_platforms: 2.5 },
      { min_platforms: 'two' },
    ])('names the accepted values of a choice: %j', async (input) => {
      const failure = await bench.fail({ disease: 'glioma', ...input });
      expect(failure.code).toBe(JsonRpcErrorCode.InvalidParams);
      expect(failure.text).toContain(Object.keys(input)[0]);
    });
  });

  describe('sort', () => {
    it('sorts by adjusted_p ascending inside each group with the 0.05 default cutoff', async () => {
      const answer = await bench.call({
        disease: 'Ovarian cancer',
        control: 'healthy',
        sort: 'adjusted_p',
      });
      expect(brief(answer)).toEqual([
        'HAGH OID21459 2.472',
        'PAEP OID20925 4.024',
        'MUC16 OID21378 3.085',
      ]);
      expect(answer.data).toMatchObject({
        total: 3,
        applied_filters: 'disease "Ovarian cancer"; control healthy; adjusted p at most 0.05',
        sorted_by:
          'platform and panel (Olink Explore 1536, Olink Explore HT, other Olink, SomaScan), then adjusted p, lowest first, then absolute log2 fold change',
      });
      expect(answer.data.notice).toBeUndefined();
      expectSameSurfaces(answer);
    });

    it('sorts by model importance descending, omits the p cutoff by default, keeps 0, and drops NULL', async () => {
      const ovarian = await bench.call({
        disease: 'Ovarian cancer',
        control: 'healthy',
        sort: 'importance',
      });
      expect(ovarian.data.rows.map((r) => [r.symbol, r.model_importance])).toEqual([
        ['HAGH', 62.1],
        ['PAEP', 12],
        ['MUC16', 10.2],
      ]);
      expect(ovarian.data).toMatchObject({
        total: 3,
        applied_filters: 'disease "Ovarian cancer"; control healthy; with model importance',
        sorted_by:
          'platform and panel (Olink Explore 1536, Olink Explore HT, other Olink, SomaScan), then model importance, highest first, then model runs chosen, then absolute log2 fold change, then adjusted p',
        notice: 'sort is importance without max_adjusted_p, so no adjusted p cutoff was applied.',
      });
      expectSameSurfaces(ovarian);

      // Glioma all_other keeps CDH15 (importance 0, p 0.107) without max_adjusted_p, drops VEGFA (NULL).
      const glioma = await bench.call({
        disease: 'Glioma',
        control: 'all_other',
        sort: 'importance',
      });
      expect(glioma.data.rows.map((r) => [r.symbol, r.model_importance])).toEqual([
        ['GFAP', 100],
        ['CDH15', 0],
      ]);
      expectSameSurfaces(glioma);

      // Explicit max_adjusted_p applies under importance and drops CDH15 (p 0.107 > 0.05).
      const gliomaStrict = await bench.call({
        disease: 'Glioma',
        control: 'all_other',
        sort: 'importance',
        max_adjusted_p: 0.05,
      });
      expect(gliomaStrict.data.rows.map((r) => r.symbol)).toEqual(['GFAP']);
      expect(gliomaStrict.data).toMatchObject({
        applied_filters:
          'disease "Glioma"; control all_other; with model importance; adjusted p at most 0.05',
      });
      expect(gliomaStrict.data.notice).toBeUndefined();
      expectSameSurfaces(gliomaStrict);
    });

    it('reports all_other importance count on empty settled healthy and never prints adjusted p undefined', async () => {
      const answer = await bench.call({
        disease: 'Ovarian cancer',
        genes: ['CRHR1'],
        sort: 'importance',
      });
      expect(answer.data).toMatchObject({
        rows: [],
        groups: [],
        total: 0,
        applied_control: 'healthy',
        notice:
          'control was not given, so these rows compare with healthy people. Against all other diseases, 1 row has published model importance; repeat with control all_other. sort is importance without max_adjusted_p, so no adjusted p cutoff was applied. CRHR1 was measured in Ovarian cancer against healthy controls; none had published model importance.',
      });
      expect(answer.data.notice).not.toContain('undefined');
      expectSameSurfaces(answer);
    });
  });

  describe('min_platforms', () => {
    it('returns agreeing proteins grouped per protein with protein-level paging and no later-group notice', async () => {
      const answer = await bench.call({
        disease: 'Ovarian cancer',
        min_platforms: 2,
      });
      expect(answer.data).toMatchObject({
        total: 2,
        applied_control: 'all_other',
        min_platforms: 2,
        groups: [
          { control: 'all_other', platform: 'olink', panel: 'Explore 1536', total: 2 },
          { control: 'all_other', platform: 'olink', panel: 'Explore HT', total: 2 },
          { control: 'all_other', platform: 'somascan', total: 2 },
        ],
        applied_filters:
          'disease "Ovarian cancer"; control all_other; min_platforms 2 (adjusted p < 0.05, |log2 fold change| >= 0.5)',
        sorted_by:
          'agreeing technologies (most first), then largest agreeing absolute log2 fold change, then lowest agreeing adjusted p, then Ensembl ID; rows grouped per protein in order Olink Explore 1536, Olink Explore HT, SomaScan',
        notice:
          'control was not given; min_platforms compares across technologies against all other diseases, so control is all_other.',
      });
      expect(
        answer.data.rows.map((r) => `${r.symbol}:${r.assay_id}:${r.platforms_agreeing}`),
      ).toEqual([
        'MUC16:OID21378:3',
        'MUC16:OID43999:3',
        'MUC16:seq.15565.102:3',
        'PAEP:OID20925:2',
        'PAEP:OID44067:2',
        'PAEP:seq.8867.4:2',
      ]);
      // All 3 profiled technologies measured both proteins -> not_measured_on omitted.
      expect(answer.data.rows.every((r) => !('not_measured_on' in r))).toBe(true);
      expect(answer.text).toContain('**Minimum platforms:** 2');
      expect(answer.text).toContain('**Proteins:** 2');
      expect(answer.text).toContain('| Platforms agreeing |');
      expect(answer.text).not.toContain('| Not measured on |');
      expectSameSurfaces(answer);

      // Protein-level pagination: limit 1 returns all 3 rows of MUC16, next_offset 1, no later-group notice.
      const page1 = await bench.call({
        disease: 'Ovarian cancer',
        control: 'all_other',
        min_platforms: '2' as never,
        limit: 1,
      });
      expect(page1.data.rows.map((r) => r.symbol)).toEqual(['MUC16', 'MUC16', 'MUC16']);
      expect(page1.data.total).toBe(2);
      expect(page1.data.next_offset).toBe(1);
      expect(page1.data.notice).toBeUndefined();
      expectSameSurfaces(page1);

      const page2 = await bench.call({
        disease: 'Ovarian cancer',
        control: 'all_other',
        min_platforms: 2,
        limit: 1,
        offset: 1,
      });
      expect(page2.data.rows.map((r) => r.symbol)).toEqual(['PAEP', 'PAEP', 'PAEP']);
      expect(page2.data.next_offset).toBeUndefined();
      expectSameSurfaces(page2);

      // Past-end page is empty, preserves total/groups/min_platforms, and matches surfaces.
      const pastEnd = await bench.call({
        disease: 'Ovarian cancer',
        control: 'all_other',
        min_platforms: 2,
        offset: 2,
      });
      expect(pastEnd.data).toMatchObject({
        rows: [],
        total: 2,
        min_platforms: 2,
        notice: 'offset 2 is past the end: the total is 2.',
      });
      expect(pastEnd.data.next_offset).toBeUndefined();
      expectSameSurfaces(pastEnd);
    });

    it('emits ignored notices for explicit sort (including fold_change) and max_adjusted_p', async () => {
      const withSort = await bench.call({
        disease: 'Ovarian cancer',
        control: 'all_other',
        min_platforms: 2,
        sort: 'fold_change',
      });
      expect(withSort.data.notice).toBe(
        'sort was ignored because min_platforms orders proteins by agreeing technologies, largest agreeing fold change, and lowest agreeing adjusted p.',
      );

      const withP = await bench.call({
        disease: 'Ovarian cancer',
        control: 'all_other',
        min_platforms: 2,
        max_adjusted_p: 0.05,
      });
      expect(withP.data.notice).toBe(
        "max_adjusted_p was ignored because min_platforms applies HPA's fixed cutoffs (adjusted p < 0.05 and |log2 fold change| >= 0.5).",
      );

      const withBoth = await bench.call({
        disease: 'Ovarian cancer',
        control: 'all_other',
        min_platforms: 2,
        sort: 'importance',
        max_adjusted_p: 0.01,
      });
      expect(withBoth.data.notice).toBe(
        "sort and max_adjusted_p were ignored because min_platforms applies HPA's cross-technology cutoffs (adjusted p < 0.05 and |log2 fold change| >= 0.5) and orders by agreeing technologies.",
      );
    });

    it('returns empty naming profiled technologies for 1- or 2-tech diseases', async () => {
      // 1-tech disease (Glioma: Explore 1536 only)
      const oneTech = await bench.call({
        disease: 'Glioma',
        control: 'all_other',
        min_platforms: 2,
      });
      expect(oneTech.data).toMatchObject({
        rows: [],
        groups: [],
        total: 0,
        min_platforms: 2,
        notice:
          'HPA profiled Glioma on 1 technology (Olink Explore 1536), so min_platforms 2 cannot match.',
      });
      expectSameSurfaces(oneTech);

      // 2-tech disease (Vasculitis: Explore HT + SomaScan) with min_platforms: 3
      const twoTech = await bench.call({
        disease: 'Vasculitis',
        control: 'all_other',
        min_platforms: 3,
      });
      expect(twoTech.data).toMatchObject({
        rows: [],
        groups: [],
        total: 0,
        min_platforms: 3,
        notice:
          'HPA profiled Vasculitis on 2 technologies (Olink Explore HT and SomaScan), so min_platforms 3 cannot match. Repeat with min_platforms 2.',
      });
      expectSameSurfaces(twoTech);
    });

    it('filters by genes and direction under min_platforms and accepts blank min_platforms as unset', async () => {
      const filtered = await bench.call({
        disease: 'Ovarian cancer',
        control: 'all_other',
        genes: ['MUC16', 'ALB'],
        direction: 'up',
        min_platforms: 2,
      });
      expect(filtered.data.total).toBe(1);
      expect(filtered.data.rows.map((r) => r.symbol)).toEqual(['MUC16', 'MUC16', 'MUC16']);
      expect(filtered.data.notice).toContain('ALB was measured in this comparison');
      expectSameSurfaces(filtered);

      // Blank min_platforms falls back to normal mode.
      const normal = await bench.call({
        disease: 'Ovarian cancer',
        min_platforms: '' as never,
      });
      expect(normal.data.applied_control).toBe('healthy');
      expect(normal.data).not.toHaveProperty('min_platforms');
    });
  });
});

describe('min_platforms sparse not_measured_on', () => {
  const bench = useTool(load);
  const withoutPaepSoma = PLASMA_TSV.split('\n')
    .filter((line) => !/^PAEP\t.*\tseq\./.test(line))
    .join('\n');
  beforeEach(() => bench.readFiles([FILE, withoutPaepSoma]));

  it('renders not_measured_on when sparse across rows and preserves surface parity', async () => {
    const sparse = await bench.call({
      disease: 'Ovarian cancer',
      control: 'all_other',
      min_platforms: 2,
    });
    expect(sparse.data.rows.find((r) => r.symbol === 'MUC16')).not.toHaveProperty(
      'not_measured_on',
    );
    expect(sparse.data.rows.find((r) => r.symbol === 'PAEP')).toMatchObject({
      platforms_agreeing: 2,
      not_measured_on: ['SomaScan'],
    });
    expect(sparse.text).toContain('| Not measured on |');
    expectSameSurfaces(sparse);
  });
});

describe('incompatible_with_min_platforms before file load', () => {
  const bench = useTool(load);

  it.each([
    [{ min_platforms: 2 }, 'disease is required'],
    [{ genes: ['MUC16'], min_platforms: 2 }, 'disease is required'],
    [{ disease: 'Ovarian cancer', platform: 'olink', min_platforms: 2 }, 'platform must be any'],
    [{ disease: 'Ovarian cancer', platform: 'somascan', min_platforms: 3 }, 'platform must be any'],
    [
      { disease: 'Ovarian cancer', control: 'healthy', min_platforms: 2 },
      'control must be omitted or all_other',
    ],
    [
      { disease: 'Ovarian cancer', control: 'class', min_platforms: 2 },
      'control must be omitted or all_other',
    ],
  ])('refuses %j before loading the disease file', async (input, expected) => {
    const failure = await bench.fail(input);
    expect(failure).toMatchObject({
      code: JsonRpcErrorCode.ValidationError,
      reason: 'incompatible_with_min_platforms',
      recovery:
        'Pass disease, leave platform as any, and omit control or pass all_other, then repeat the call.',
    });
    expect(failure.message).toContain(expected);
    // File was not preloaded and must not have been requested.
    expect(bench.atlas.requests).toEqual([]);
  });
});

// ── A page at the cap ───────────────────────────────────────────────────

/** More rows than one call returns: the assays of made-up numbers, ranked by them. */
const MANY_ROWS = `${PLASMA_TSV.split('\n')[0]}\n${Array.from(
  { length: 1005 },
  (_, index) =>
    `GFAP\tENSG00000131095\tOID${90_000 + index}\tGlioma\tCancer\tAll other diseases\t${(2000 - index) / 1000}\t1.00E-9\t\t\t\t\t\n`,
).join('')}`;

describe('a limit', () => {
  const bench = useTool(load);
  beforeEach(() => bench.readFiles([FILE, MANY_ROWS]));
  const input = { disease: 'glioma', control: 'all_other' as const };

  it('at the cap is taken as it is, omitting panel and model_runs for unknown OID prefixes', async () => {
    const answer = await bench.call({ ...input, limit: 1000 });
    expect(answer.data.rows).toHaveLength(1000);
    expect(answer.data).toMatchObject({
      total: 1005,
      next_offset: 1000,
      groups: [{ control: 'all_other', platform: 'olink', total: 1005 }],
    });
    expect(answer.data.rows[0]).not.toHaveProperty('panel');
    expect(answer.data.rows[0]).not.toHaveProperty('model_runs');
    expect(answer.data.groups[0]).not.toHaveProperty('panel');
    expect(answer.data.notice).toBeUndefined();
    expectSameSurfaces(answer);
  });

  it('over the cap is lowered to it, and says so', async () => {
    const { data } = await bench.call({ ...input, limit: 5000 });
    expect(data.rows).toHaveLength(1000);
    expect(data.next_offset).toBe(1000);
    expect(data.notice).toBe(
      'limit was 5,000; this tool returns at most 1,000 per call. If the answer has a next_offset, pass it to continue.',
    );
    const rest = await bench.call({ ...input, limit: 5000, offset: 1000 });
    expect(rest.data.rows).toHaveLength(5);
    expect(rest.data.rows[0]?.assay_id).toBe('OID91000');
    expect(rest.data.next_offset).toBeUndefined();
  });

  it('that is not given is 25', async () => {
    expect((await bench.call(input)).data.rows).toHaveLength(25);
  });
});

describe('with HPA_CLAMP_LIMITS=false', () => {
  const bench = useTool(load, { env: { HPA_CLAMP_LIMITS: 'false' } });
  beforeEach(() => bench.readFiles([FILE, PLASMA_TSV]));

  it('a limit over the cap is refused, with the cap in the message', async () => {
    expect(await bench.fail({ disease: 'glioma', limit: 1001 })).toMatchObject({
      code: JsonRpcErrorCode.ValidationError,
      reason: 'limit_too_large',
      message: 'limit was 1,001, and this tool returns at most 1,000 per call.',
      data: { requested: 1001, cap: 1000 },
      recovery:
        'Repeat the call with limit at or below the cap named in this error, then continue with offset.',
    });
  });

  it('a limit at the cap is taken', async () => {
    const { data } = await bench.call({ disease: 'glioma', control: 'all_other', limit: 1000 });
    expect(data.rows).toHaveLength(data.total);
  });

  it('refuses > 100 resolved genes as too_many_genes before loading rows', async () => {
    const ids = [...BUNDLED_SNAPSHOT.genes.keys()].slice(0, 101);
    const failure = await bench.fail({ genes: ids });
    expect(failure).toMatchObject({
      code: JsonRpcErrorCode.ValidationError,
      reason: 'too_many_genes',
      message: '101 genes were given, and this tool reads at most 100 per call.',
      data: { requested: 101, cap: 100 },
    });
    expect(String(failure.recovery)).toContain('100');
  });

  it('accepts > 100 raw inputs that resolve to <= 100 distinct genes', async () => {
    const excluded = new Set<string>([PLASMA_GENES.ALB, PLASMA_GENES.PAEP]);
    const pool = [...BUNDLED_SNAPSHOT.genes.keys()].filter((id) => !excluded.has(id));
    const raw = [
      'ALB',
      'P02768',
      'alb',
      'ENSG00000163631.18',
      'PAEP',
      'P09466',
      'paep',
      ...pool.slice(0, 98),
    ];
    expect(raw).toHaveLength(105);
    const answer = await bench.call({ genes: raw, disease: 'ovarian cancer' });
    expect(answer.data).toMatchObject({
      deferred: [],
      applied_filters: expect.stringContaining('genes (100 resolved)'),
    });
  });
});

describe('over-cap gene lists', () => {
  const bench = useTool(load);
  const plasmaIds = new Set<string>([
    PLASMA_GENES.ALB,
    PLASMA_GENES.CRHR1,
    PLASMA_GENES.GFAP,
    PLASMA_GENES.MUC16,
    PLASMA_GENES.PAEP,
    ...PLASMA_GENES.PINX1,
  ]);
  const others = [...BUNDLED_SNAPSHOT.genes.keys()].filter((id) => !plasmaIds.has(id));

  beforeEach(() => bench.readFiles([FILE, PLASMA_TSV]));

  it('reads first 100 genes, settles control on them, scopes results, and names applied_control in notice', async () => {
    // Gene 1 is ALB (all_other only in Parkinson's); gene 101 is PAEP (has healthy rows in Ovarian cancer).
    // If settleControl saw PAEP, applied_control would become healthy instead of all_other.
    const ids = [
      PLASMA_GENES.ALB,
      ...others.slice(0, 99),
      PLASMA_GENES.PAEP,
      ...others.slice(99, 118),
    ];
    expect(ids).toHaveLength(120);

    const first = await bench.call({ genes: ['p21', 'XIST', ...ids] });
    expect(first.data.applied_control).toBe('all_other');
    expect(first.data.rows.every((row) => row.ensembl_id === PLASMA_GENES.ALB)).toBe(true);
    expect(first.data.rows.length).toBeGreaterThan(0);
    expect(first.data.deferred).toEqual(ids.slice(100));
    expect(first.data).toMatchObject({
      candidates: [{ input: 'p21' }],
      not_found: [{ input: 'XIST' }],
      applied_filters: expect.stringContaining('genes (100 resolved)'),
    });
    expect(first.data.notice).toContain('at most 100 genes per call');
    expect(first.data.notice).toContain('control set to all_other');
    expect(first.text).toContain('**Deferred:**');
    expectSameSurfaces(first);

    const rest = await bench.call({
      genes: first.data.deferred,
      control: first.data.applied_control,
    });
    expect(rest.data.applied_control).toBe('all_other');
    expect(rest.data.rows.some((row) => row.ensembl_id === PLASMA_GENES.PAEP)).toBe(true);
    expect(rest.data.deferred).toEqual([]);
    expectSameSurfaces(rest);
  });

  it('rejects > 1,000 deduplicated raw gene inputs with InvalidParams', async () => {
    const tooManyRaw = [...BUNDLED_SNAPSHOT.genes.keys()].slice(0, 1001);
    const failure = await bench.fail({ genes: tooManyRaw });
    expect(failure.code).toBe(JsonRpcErrorCode.InvalidParams);
  });
});

// ── The file and the release ────────────────────────────────────────────

describe('a failure of the whole call', () => {
  const bench = useTool(load);
  const input = { disease: 'ovarian cancer' };

  it('while the file is downloading gives the seconds to wait', async () => {
    bench.atlas.on(FILE_URL, hangs);
    const call = bench.start(input);
    await until(() => bench.atlas.urls.includes(FILE_URL));
    const failure = await settle(call);
    expect(failure).toMatchObject({
      code: JsonRpcErrorCode.ServiceUnavailable,
      reason: 'data_loading',
      message: `The data file ${FILE} is still loading. Repeat the call in 10 seconds.`,
      data: { retryAfter: 10, retryable: true },
      recovery:
        'Wait the seconds in retryAfter, then repeat this same call. hpa_list_reference with topic data_status shows progress.',
    });
    expect(failure.text).toContain('Repeat the call in 10 seconds.');
  });

  it('after a refused download names the file and the seconds to wait', async () => {
    bench.atlas.on(FILE_URL, fails(404));
    const call = bench.start(input);
    await until(() => bench.atlas.urls.includes(FILE_URL));
    const failure = await settle(call);
    expect(failure).toMatchObject({
      code: JsonRpcErrorCode.ServiceUnavailable,
      reason: 'data_load_failed',
      data: { retryable: true },
      recovery:
        'Repeat the call after the seconds in retryAfter. hpa_list_reference with topic data_status names the file and the cause.',
    });
    expect(failure.text).toContain(`The data file ${FILE} could not be loaded.`);
    expect(failure).toHaveProperty('data.retryAfter');
  });

  it('is the cancellation when the caller leaves', async () => {
    bench.atlas.on(FILE_URL, hangs);
    const caller = new AbortController();
    const call = bench.start(input, { signal: caller.signal });
    await until(() => bench.atlas.urls.includes(FILE_URL));
    caller.abort(new Error('The user pressed stop.'));
    expect(await settle(call)).toMatchObject({
      code: JsonRpcErrorCode.RequestCancelled,
      message: 'The user pressed stop.',
    });
    // Others may wait for the same file, so its download goes on.
    expect(bench.atlas.requests[0]?.signal.aborted).toBe(false);
  });

  it('that waits for the names of a new release ends with its time', async () => {
    await bench.readFiles([FILE, PLASMA_TSV]);
    bench.publish({ version: '27.0', date: '2027-05-05' });
    bench.atlas.on(GENE_TABLE_URL, hangs);
    const early = bench.start(input);
    await advanceUntil(() => bench.atlas.urls.includes(GENE_TABLE_URL));
    const late = bench.start(input);
    expect(answered(await settle(early)).data.release).toBe(RELEASE_LINE);
    expect(await settle(late)).toMatchObject({
      code: JsonRpcErrorCode.Timeout,
      reason: 'deadline_exceeded',
      recovery:
        'Repeat this same call. Parts already read are kept, so it continues from there; ask for fewer genes if it happens again.',
    });
  });
});

describe('when HPA moves to another release during the call', () => {
  const bench = useTool(load);
  const NEXT = '27.0_2027-05-05';

  it('the answer is from the profiles of the new one alone', async () => {
    await bench.readFiles([FILE, PLASMA_TSV]);
    // The later profiles measured PAEP again, and nothing else in ovarian cancer.
    const later = PLASMA_TSV.split('\n')
      .filter((line) => !line.includes('Ovarian cancer') || /^PAEP\t.*\tHealthy\t/.test(line))
      .join('\n')
      .replace('4.024\t2.63E-53', '5.5\t1.00E-60');
    await buildIndexFile(
      join(bench.folder.path, 'v1', NEXT, `${FILE}.db`),
      downloadOf(FILE, later, { identity: { file: FILE, release: NEXT } }),
    );
    const release = { version: '27.0', date: '2027-05-05' };
    bench.publish(release, { genes: BUNDLED_SNAPSHOT.genes });

    const call = bench.start({ disease: 'ovarian cancer', genes: ['PAEP', 'XIST'], limit: 5000 });
    await advanceUntil(() => bench.atlas.urls.includes(GENE_TABLE_URL));
    const { getReleaseStatus } = await import('@/services/vocabulary/release.js');
    await until(() => getReleaseStatus().release.version === '27.0');
    const { getIndexStatus } = await import('@/services/index/index-store.js');
    // The earlier file is open too, and has more rows.
    const rowsOfLater = later.trimEnd().split('\n').length - 1;
    await until(() => getIndexStatus(release).files.some(({ rows }) => rows === rowsOfLater));
    const answer = answered(await settle(call)) as Answer;

    expect(brief(answer)).toEqual(['PAEP OID20925 5.5']);
    expect(answer.data.release).toBe('27.0, 2027-05-05');
    expect(answer.data.credit).toMatch(/^Human Protein Atlas \(v27\.proteinatlas\.org\)/);
    expect(answer.data.notice).toBe(
      'The Human Protein Atlas moved to release 27.0 during this call, so everything here was read again from it. limit was 5,000; this tool returns at most 1,000 per call. If the answer has a next_offset, pass it to continue. HPA holds protein-coding genes only and lists none under "XIST". Pass the gene symbol if you know it. To search gene names and descriptions, use hpa_search_genes with query. control was not given, so these rows compare with healthy people.',
    );
    expect(answer.text.split('**Notice:**')).toHaveLength(2);
    expect(answer.text.split('**Credit:**')).toHaveLength(2);
    expect(answer.text.split('**Filters:**')).toHaveLength(2);
    expectSameSurfaces(answer);
  });
});
