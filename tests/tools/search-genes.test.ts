/**
 * @fileoverview Tests for `hpa_search_genes`: what is sent to HPA, which genes are left
 * and in what order, and what an answer says when none are.
 * @module tests/tools/search-genes.test
 */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { describe, expect, it } from 'vitest';
import type { ColumnValue } from '@/services/atlas/types.js';
import { ATLAS_TABLE, atlasRow, copiesOf } from '../helpers/atlas-rows.js';
import { BUNDLED_SNAPSHOT } from '../helpers/bundled-snapshot.js';
import { CPTAC_TSV, cancerRow, prognostic, survivalHeader } from '../helpers/cancer-rows.js';
import { flush, settle } from '../helpers/clock.js';
import {
  delayed,
  fails,
  finds,
  hangs,
  type Reply,
  readSearch,
  SEARCH_URL,
  type SearchTable,
  sends,
} from '../helpers/fake-atlas.js';
import { GENE_IDS } from '../helpers/fixtures.js';
import { expectSameSurfaces } from '../helpers/surfaces.js';
import {
  advanceUntil,
  answered,
  type BenchOptions,
  finishOnNewRelease,
  HPA_CREDIT,
  RELEASE_LINE,
  SAVED_RELEASE,
  type ToolAnswer,
  type ToolBench,
  useTool,
} from '../helpers/tool-bench.js';

const load = async () =>
  (await import('@/mcp-server/tools/definitions/search-genes.tool.js')).searchGenesTool;
type SearchTool = Awaited<ReturnType<typeof load>>;

/** A search also states its filters and its order. */
interface Answer extends ToolAnswer<SearchTool> {
  readonly data: ToolAnswer<SearchTool>['data'] & { applied_filters: string; sorted_by: string };
}
interface SearchBench extends ToolBench<SearchTool> {
  call(...args: Parameters<ToolBench<SearchTool>['call']>): Promise<Answer>;
}
const useSearch = (options?: BenchOptions) => useTool(load, options) as SearchBench;

const { ALB, CEACAM5, CYP3A4, OR4F5, SLC30A8 } = GENE_IDS;

const ISLET_CELLS = { source: 'cell_type_rna', name: 'pancreatic islet cells' } as const;
const ISLETS =
  'cell_type_category_rna:Pancreatic islet cells;Cell type enriched,Group enriched,Cell type enhanced';
const MEMBRANE = 'protein_class:Predicted membrane proteins';
const ANNULUS = 'subcell_location:Annulus';
const EVERY_GENE = '';

const GTEX = 'Includes GTEx v8, which is not the most current GTEx release: gtexportal.org.';
const SINGLE_CELL =
  'Single-cell data: Karlsson M et al., Sci Adv 2021, doi:10.1126/sciadv.abh2169. Built from public datasets including Tabula Sapiens; see its data policy.';
const SUBCELLULAR = 'Subcellular data: Thul PJ et al., Science 2017, doi:10.1126/science.aal3321.';
const PROTEIN_CLASSES =
  'Protein classes include UniProt (CC BY 4.0), IUPHAR (CC BY-SA 4.0), TCDB (CC BY-SA 3.0), and TFClass data.';

const NO_GENES = { genes: [], candidates: [], not_found: [] };

/** Answers searches from the captured rows, or from others. */
const finding = (matches: SearchTable['matches'] = {}, rows = ATLAS_TABLE.rows): Reply =>
  finds({ ...ATLAS_TABLE, rows, matches });

/** Answers every search with no gene, and every count with 0. */
const findingNothing: Reply = (request) =>
  finding({ [readSearch(request.url).search]: [] })(request);

const countsTo = (count: number): Reply =>
  sends(null, {
    headers: { 'content-type': 'text/html; charset=UTF-8', 'x-total-results': String(count) },
  });

/** Answers the counts of some searches, and the rest from another reply. */
const counting =
  (counts: Readonly<Record<string, Reply | number>>, otherwise: Reply): Reply =>
  (request) => {
    const count = request.method === 'HEAD' ? counts[readSearch(request.url).search] : undefined;
    if (count === undefined) return otherwise(request);
    return (typeof count === 'number' ? countsTo(count) : count)(request);
  };

const symbolsOf = ({ data }: Answer): string[] => data.genes.map(({ symbol }) => symbol);

/** The first genes of the package's gene list that have no row of their own. */
const otherGenes = (count: number): string[] =>
  [...BUNDLED_SNAPSHOT.genes.keys()]
    .filter((id) => !(Object.values(GENE_IDS) as string[]).includes(id))
    .slice(0, count);

describe('hpa_search_genes', () => {
  const bench = useSearch();
  const { atlas } = bench;

  /** Every search sent so far, not percent-encoded. */
  const sent = () => atlas.urls.map((url) => readSearch(url).search);
  const answersWith = (...replies: [Reply, ...Reply[]]) => atlas.on(SEARCH_URL, ...replies);

  describe('a search', () => {
    it('finds surface proteins of pancreatic islets', async () => {
      const together = `${ISLETS} AND ${MEMBRANE} AND subcell_location:Plasma membrane`;
      answersWith(finding({ [together]: [SLC30A8] }));
      const answer = await bench.call({
        elevated_in: [ISLET_CELLS],
        protein_class: ['Predicted membrane proteins'],
        location: 'Plasma membrane',
      });
      expect(answer.data).toEqual({
        genes: [
          {
            symbol: 'SLC30A8',
            ensembl_id: SLC30A8,
            uniprot: ['Q8IWU4'],
            description: 'Solute carrier family 30 member 8',
            protein_classes: [
              'Biomarker genes',
              'Human disease related genes',
              'Predicted intracellular proteins',
              'Predicted membrane proteins',
              'Transporters',
            ],
            classes: [
              {
                source: 'cell_type_rna',
                class: 'Cell type enriched',
                score: 5,
                elevated_in: ['Pancreatic islet cells'],
              },
              {
                source: 'tissue_rna',
                class: 'Tissue enriched',
                score: 4,
                elevated_in: ['pancreas'],
              },
            ],
            values: [
              {
                source: 'cell_type_rna',
                name: 'Pancreatic islet cells',
                value: 684,
                unit: 'nCPM',
              },
            ],
            main_locations: ['Vesicles', 'Plasma membrane'],
            location_reliability: 'Supported',
            predicted_membrane: true,
            stained_plasma_membrane: true,
            page_url: 'https://v26.proteinatlas.org/ENSG00000164756-SLC30A8',
          },
        ],
        total: 1,
        candidates: [],
        not_found: [],
        release: RELEASE_LINE,
        credit: [HPA_CREDIT, GTEX, SINGLE_CELL, SUBCELLULAR, PROTEIN_CLASSES].join(' '),
        applied_filters:
          'elevated_in "Pancreatic islet cells" (cell_type_rna, any level); protein_class "Predicted membrane proteins"; location "Plasma membrane"',
        sorted_by:
          'cell_type_rna value in Pancreatic islet cells, highest first; genes without one last, then gene symbol',
      });
      expectSameSurfaces(answer);
      expect(atlas.urls.map(readSearch)).toEqual([
        { search: together, genes: [], columns: ['eg', 'sc_RNA_Pancreatic_islet_cells'] },
        {
          search: `external_id:${SLC30A8}`,
          genes: [SLC30A8],
          columns: expect.arrayContaining(['eg', 'pc', 'scml', 'sc_RNA_Pancreatic_islet_cells']),
        },
      ]);
    });

    it('sends every filter as its clause', async () => {
      const together = [
        'tissue_category_rna:Intestine;Tissue enriched',
        ISLETS,
        MEMBRANE,
        'protein_class:Transporters',
        'uniprot_keyword:Disease;Diabetes mellitus',
        'subcell_location:Vesicles;Main location',
        'sa_location:Secreted to blood',
        'multiplex_tissue:Pancreas;Pancreas;Beta cells',
        'prognostic:Kidney Renal Clear Cell Carcinoma;Unfavorable - validated prognostic',
        'cancer_de_ms_cptac:Lung adenocarcinoma,Lung Squamous Cell Carcinoma;Upregulated',
        'chromosome:8',
      ].join(' AND ');
      const survival = prognostic('unfavorable', 'validated', '5.00e-4');
      const row = atlasRow('SLC30A8', {
        [survivalHeader('Kidney Renal Clear Cell Carcinoma (TCGA)')]: survival,
        [survivalHeader('Kidney Renal Clear Cell Carcinoma (validation)')]: survival,
      });
      answersWith(finding({ [together]: [SLC30A8] }, [row]));
      await bench.readFiles(['cancer_cptac', CPTAC_TSV]);
      const answer = await bench.call({
        elevated_in: [{ source: 'tissue_rna', name: 'intestine', level: 'enriched' }, ISLET_CELLS],
        protein_class: ['predicted membrane proteins', 'transporters'],
        keyword: { type: 'disease', value: 'diabetes mellitus' },
        location: 'vesicles',
        location_role: 'main',
        secreted_to: 'blood',
        stained_cell_type: { tissue: 'pancreas', cell_type: 'beta cells' },
        prognostic: { cancer: 'renal cancer', direction: 'unfavorable', validated_only: true },
        tumor_protein: { cancer: 'lung cancer', direction: 'up' },
        advanced_query: 'chromosome:8',
      });
      expect(sent()[0]).toBe(together);
      expect(symbolsOf(answer)).toEqual(['SLC30A8']);
      expect(answer.data.applied_filters).toBe(
        [
          'elevated_in "Intestine" (tissue_rna, enriched)',
          'elevated_in "Pancreatic islet cells" (cell_type_rna, any level)',
          'protein_class "Predicted membrane proteins"',
          'protein_class "Transporters"',
          'keyword "Diabetes mellitus" (disease)',
          'location "Vesicles" (main location)',
          'secreted_to "Secreted to blood"',
          'stained_cell_type "Beta cells" in "Pancreas"',
          'prognostic "Kidney Renal Clear Cell Carcinoma" (unfavorable, validated only)',
          'tumor_protein "Lung adenocarcinoma", "Lung Squamous Cell Carcinoma" (up)',
          'advanced_query "chromosome:8"',
        ].join('; '),
      );
      expect(answer.data.credit).toContain('doi:10.1126/science.aan2507');
      expect(answer.data.credit).toContain('CPTAC');
      expectSameSurfaces(answer);
    });

    it('shows the value of the tissue asked for, and says which group its class is of', async () => {
      const search = 'tissue_category_rna:Intestine;Is highest expressed';
      answersWith(finding({ [search]: [SLC30A8, CEACAM5] }));
      const answer = await bench.call({
        elevated_in: [{ source: 'tissue_rna', name: 'colon', level: 'highest' }],
      });
      expect(answer.data.genes.map(({ symbol, values }) => [symbol, values])).toEqual([
        ['CEACAM5', [{ source: 'tissue_rna', name: 'colon', value: 920.3, unit: 'nTPM' }]],
        ['SLC30A8', [{ source: 'tissue_rna', name: 'colon', value: 0.3, unit: 'nTPM' }]],
      ]);
      expect(answer.data.notice).toBe(
        'HPA classes colon under Intestine, with duodenum, rectum, and small intestine.',
      );
    });

    it('shows the class set among neurons alone when that is where a name was looked for', async () => {
      const dopaminergic = 'Single nuclei brain RNA - Dopaminergic [nCPM]';
      // Made up after SLC18A2, which is group enriched with score 5 and has 514.0 there.
      const row = atlasRow('SLC30A8', {
        'RNA single nuclei brain neurons specificity': 'Group enriched',
        'RNA single nuclei brain neurons specificity score': '5',
        'RNA single nuclei brain neurons specific nCPM': {
          Dopaminergic: '514.0',
          Monoaminergic: '400.1',
        },
        [dopaminergic]: '514.0',
      });
      answersWith(
        finding(
          {
            'sc_brain_region_neuron_category_rna:Dopaminergic;Cell type enriched,Group enriched,Cell type enhanced':
              [SLC30A8],
          },
          [row],
        ),
      );
      const answer = await bench.call({
        elevated_in: [{ source: 'brain_cell_type_rna', name: 'dopaminergic' }],
        show_classes: ['brain_cell_type_rna'],
      });
      const [gene] = answer.data.genes;
      expect(gene?.classes).toEqual([
        {
          source: 'brain_cell_type_rna',
          among_neurons: true,
          class: 'Group enriched',
          score: 5,
          elevated_in: ['Dopaminergic', 'Monoaminergic'],
        },
        // The class among all brain cells was asked for beside it.
        {
          source: 'brain_cell_type_rna',
          class: 'Cell type enhanced',
          elevated_in: ['Specialized neurotransmitter neurons'],
        },
      ]);
      expect(gene?.values).toEqual([
        { source: 'brain_cell_type_rna', name: 'Dopaminergic', value: 514, unit: 'nCPM' },
      ]);
      expectSameSurfaces(answer);
    });

    it('leaves out what HPA has no value for, and keeps zeros', async () => {
      answersWith(finding({ [`${ISLETS}`]: [CEACAM5, OR4F5] }));
      const answer = await bench.call({ elevated_in: [ISLET_CELLS] });
      const [first, second] = answer.data.genes;
      expect(first?.values).toEqual([
        { source: 'cell_type_rna', name: 'Pancreatic islet cells', value: 0, unit: 'nCPM' },
      ]);
      expect(second).toEqual({
        symbol: 'OR4F5',
        ensembl_id: OR4F5,
        uniprot: [],
        description: 'Olfactory receptor family 4 subfamily F member 5',
        protein_classes: expect.any(Array),
        classes: [
          { source: 'cell_type_rna', class: 'Not detected' },
          { source: 'tissue_rna', class: 'Not detected' },
        ],
        values: [
          { source: 'cell_type_rna', name: 'Pancreatic islet cells', value: 0, unit: 'nCPM' },
        ],
        predicted_membrane: expect.any(Boolean),
        page_url: 'https://v26.proteinatlas.org/ENSG00000186092-OR4F5',
      });
      expectSameSurfaces(answer);
    });

    it('tells a protein that was looked for at the membrane from one that never was', async () => {
      // The locations HPA gives AKR1B10 in release 26.0: cytosol, and the membrane in addition.
      const added = atlasRow('CYP3A4', { 'Subcellular additional location': ['Plasma membrane'] });
      answersWith(finding({}, [atlasRow('ALB'), atlasRow('CEACAM5'), added, atlasRow('OR4F5')]));
      const answer = await bench.call({ genes: ['ALB', 'CEACAM5', 'CYP3A4', 'OR4F5'] });
      expect(
        answer.data.genes.map(({ symbol, stained_plasma_membrane, secretome_location }) => [
          symbol,
          stained_plasma_membrane,
          secretome_location,
        ]),
      ).toEqual([
        ['ALB', false, 'Secreted to blood'],
        ['CEACAM5', true, undefined],
        ['CYP3A4', true, undefined],
        ['OR4F5', undefined, undefined],
      ]);
      expectSameSurfaces(answer);
    });
  });

  describe('a search by survival', () => {
    const LUNG = ['Lung Adenocarcinoma', 'Lung Squamous Cell Carcinoma'];
    const cell = (cohort: string) => survivalHeader(cohort);
    const favorable = `prognostic:${LUNG.join(',')};Favorable - potential prognostic,Favorable - validated prognostic`;

    it('says in which cancer each gene matched, with its p, strongest first', async () => {
      const albumin = cancerRow('ALB', {
        [cell('Lung Adenocarcinoma (TCGA)')]: prognostic('favorable', 'potential', '4.10e-4'),
        // Lower, and in the direction that was not asked for.
        [cell('Lung Squamous Cell Carcinoma (TCGA)')]: prognostic(
          'unfavorable',
          'potential',
          '1.00e-9',
        ),
        [cell('Lung Squamous Cell Carcinoma (validation)')]: null,
      });
      const cea = cancerRow('CEACAM5', {
        [cell('Lung Squamous Cell Carcinoma (TCGA)')]: prognostic(
          'favorable',
          'validated',
          '2.00e-4',
        ),
        [cell('Lung Squamous Cell Carcinoma (validation)')]: prognostic(
          'favorable',
          'validated',
          '6.00e-6',
        ),
      });
      answersWith(finding({ [favorable]: [ALB, CEACAM5] }, [albumin, cea]));
      const answer = await bench.call({
        prognostic: { cancer: 'lung cancer', direction: 'favorable' },
      });
      expect(symbolsOf(answer)).toEqual(['CEACAM5', 'ALB']);
      expect(answer.data.sorted_by).toBe(
        'log-rank p of the survival results that match prognostic, lowest first, then gene symbol',
      );
      expect(answer.data.genes[1]?.survival).toEqual([
        {
          cancer: 'Lung Adenocarcinoma',
          cohort: 'tcga',
          verdict: 'prognostic',
          direction: 'favorable',
          strength: 'potential',
          log_rank_p: 0.00041,
          log_rank_p_text: '4.10e-4',
        },
        {
          cancer: 'Lung Adenocarcinoma',
          cohort: 'validation',
          verdict: 'unprognostic',
          log_rank_p: 0.0756,
          log_rank_p_text: '7.56e-2',
        },
        {
          cancer: 'Lung Squamous Cell Carcinoma',
          cohort: 'tcga',
          verdict: 'prognostic',
          direction: 'unfavorable',
          strength: 'potential',
          log_rank_p: 1e-9,
          log_rank_p_text: '1.00e-9',
        },
      ]);
      expect(answer.data.notice).toBe(
        'HPA splits patients at the RNA level with the lowest log-rank p, so each p overstates significance, and a survival association is not a cause.',
      );
      expectSameSurfaces(answer);
    });

    it('ranks validated results alone when only those were asked for', async () => {
      const validated = `prognostic:${LUNG.join(',')};Favorable - validated prognostic,Unfavorable - validated prognostic`;
      const lung = (tcga: ColumnValue, validation: ColumnValue) => ({
        [cell('Lung Squamous Cell Carcinoma (TCGA)')]: tcga,
        [cell('Lung Squamous Cell Carcinoma (validation)')]: validation,
      });
      const albumin = cancerRow('ALB', {
        ...lung(
          prognostic('favorable', 'validated', '5.00e-4'),
          prognostic('favorable', 'validated', '5.00e-4'),
        ),
        [cell('Lung Adenocarcinoma (TCGA)')]: prognostic('favorable', 'potential', '1.00e-9'),
      });
      const cea = cancerRow(
        'CEACAM5',
        lung(
          prognostic('unfavorable', 'validated', '3.00e-4'),
          prognostic('unfavorable', 'validated', '3.00e-4'),
        ),
      );
      answersWith(finding({ [validated]: [ALB, CEACAM5] }, [albumin, cea]));
      const answer = await bench.call({
        prognostic: { cancer: 'lung cancer', validated_only: true },
      });
      expect(symbolsOf(answer)).toEqual(['CEACAM5', 'ALB']);
    });

    it('keeps the order of a place or a query, and shows no survival without the filter', async () => {
      const both = `${ISLETS} AND ${favorable}`;
      const rows = [cancerRow('ALB'), cancerRow('CEACAM5')];
      answersWith(finding({ [both]: [ALB, CEACAM5] }, rows));
      const placed = await bench.call({
        elevated_in: [ISLET_CELLS],
        prognostic: { cancer: 'lung cancer', direction: 'favorable' },
      });
      expect(placed.data.sorted_by).toContain('cell_type_rna value in Pancreatic islet cells');
      expect(placed.data.genes[0]?.survival).toHaveLength(4);

      const { data } = await bench.call({ genes: ['ALB'] });
      expect(data.genes[0]).not.toHaveProperty('survival');
    });
  });

  describe('a search by tumor protein', () => {
    const CPTAC_URL = 'https://www.proteinatlas.org/download/tsv/cancer_cptac.tsv.zip';
    const lungClause = (changes: string) =>
      `cancer_de_ms_cptac:Lung adenocarcinoma,Lung Squamous Cell Carcinoma;${changes}`;
    const UP = lungClause('Upregulated');
    const ANY = lungClause('Upregulated,Downregulated');

    /** Label, gene, p, and log2 fold change. */
    const changesFile = (...rows: readonly (readonly [string, string, string, string])[]) =>
      `${[
        'Cancer\tGene\tGene name\tpval_adj\tlogFC',
        ...rows.map(([cancer, gene, p, change]) => [cancer, gene, '', p, change].join('\t')),
      ].join('\n')}\n`;
    /** OR4F5 isn't in it. */
    const LUNG = changesFile(
      ['Lung AC', ALB, '0.001', '0.9'],
      ['Lung SQCC', ALB, '0.2', '3'],
      ['Lung AC', CEACAM5, '0.01', '0.6'],
      ['Lung SQCC', CEACAM5, '0.00001', '1.4'],
      ['Colon AC', CEACAM5, '0.00001', '5'],
      ['Lung AC', CYP3A4, '0.02', '1.4'],
      ['Lung SQCC', CYP3A4, '0.001', '-2.5'],
      ['Lung AC', SLC30A8, '0.001', '-0.7'],
      ['Lung SQCC', SLC30A8, '0.04', '0.51'],
    );

    it.each([
      // ALB has 3 without significance, CEACAM5 5 in another cancer, and CYP3A4 a larger fall.
      [
        'up',
        UP,
        [ALB, CEACAM5, CYP3A4, OR4F5, SLC30A8],
        ['CEACAM5', 'CYP3A4', 'ALB', 'SLC30A8', 'OR4F5'],
        'largest rise first',
      ],
      [
        'down',
        lungClause('Downregulated'),
        [CYP3A4, OR4F5, SLC30A8],
        ['CYP3A4', 'SLC30A8', 'OR4F5'],
        'largest fall first',
      ],
      [
        'any',
        ANY,
        [ALB, CEACAM5, CYP3A4, OR4F5, SLC30A8],
        ['CYP3A4', 'CEACAM5', 'ALB', 'SLC30A8', 'OR4F5'],
        'largest first, up or down',
      ],
    ] as const)(
      '%s puts the largest change that matches first, equal ones by symbol, and a gene without one last',
      async (direction, clause, found, order, first) => {
        await bench.readFiles(['cancer_cptac', LUNG]);
        answersWith(finding({ [clause]: found }));
        const tumor_protein = { cancer: 'lung cancer', direction };
        const answer = await bench.call({ tumor_protein });
        expect(symbolsOf(answer)).toEqual(order);
        expect(answer.data.sorted_by).toBe(
          `log2 fold change of the results that match tumor_protein, ${first}; genes without one last, then gene symbol`,
        );
        expect(answer.data).not.toHaveProperty('notice');

        const next = await bench.call({ tumor_protein, limit: 1, offset: 1 });
        expect(symbolsOf(next)).toEqual([order[1]]);
        expect(next.data.next_offset).toBe(2);
      },
    );

    it('shows the change in every cancer searched, in both parts of the answer', async () => {
      await bench.readFiles(['cancer_cptac', CPTAC_TSV]);
      answersWith(finding({ [ANY]: [ALB, CEACAM5, OR4F5] }));
      const answer = await bench.call({ tumor_protein: { cancer: 'lung cancer' } });
      expect(answer.data.genes.map(({ symbol, tumor_protein }) => [symbol, tumor_protein])).toEqual(
        [
          [
            'ALB',
            [
              {
                cancer: 'Lung adenocarcinoma',
                log2_fold_change: -1.01337,
                adjusted_p: 2.67548338772306e-29,
                adjusted_p_text: '2.67548338772306e-29',
              },
              {
                cancer: 'Lung Squamous Cell Carcinoma',
                log2_fold_change: -1.15953,
                adjusted_p: 1.61387320309082e-30,
                adjusted_p_text: '1.61387320309082e-30',
              },
            ],
          ],
          [
            'CEACAM5',
            [
              {
                cancer: 'Lung adenocarcinoma',
                log2_fold_change: 0.684313,
                adjusted_p: 0.0171002799941248,
                adjusted_p_text: '0.0171002799941248',
              },
              {
                cancer: 'Lung Squamous Cell Carcinoma',
                log2_fold_change: 0.38087,
                adjusted_p: 1,
                adjusted_p_text: '1',
              },
            ],
          ],
          ['OR4F5', []],
        ],
      );
      const table = answer.text.split(
        '## Protein in tumor against normal tissue, in the cancer filtered by\n\n',
      )[1];
      expect(table?.split('\n').slice(0, 6)).toEqual([
        '| Gene | Cancer | log2 fold change | Adjusted p | p as published |',
        '| :-- | :-- | :-- | :-- | :-- |',
        '| ALB | Lung adenocarcinoma | -1.01337 | 2.67548338772306e-29 | 2.67548338772306e-29 |',
        '| ALB | Lung Squamous Cell Carcinoma | -1.15953 | 1.61387320309082e-30 | 1.61387320309082e-30 |',
        '| CEACAM5 | Lung adenocarcinoma | 0.684313 | 0.0171002799941248 | 0.0171002799941248 |',
        '| CEACAM5 | Lung Squamous Cell Carcinoma | 0.38087 | 1 | 1 |',
      ]);
      expectSameSurfaces(answer);
    });

    it('ranks every gene of a long answer', async () => {
      const ids = otherGenes(1100);
      await bench.readFiles([
        'cancer_cptac',
        changesFile(
          ...ids.map((id, index) => ['Lung AC', id, '0.001', String(1 + index / 1000)] as const),
        ),
      ]);
      answersWith(finding({ [UP]: ids }, copiesOf('ALB', ids)));
      const { data } = await bench.call({
        tumor_protein: { cancer: 'lung cancer', direction: 'up' },
        limit: 2,
      });
      expect(
        data.genes.map(({ ensembl_id, tumor_protein }) => [
          ensembl_id,
          tumor_protein?.[0]?.log2_fold_change,
        ]),
      ).toEqual([
        [ids[1099], 2.099],
        [ids[1098], 2.098],
      ]);
      expect(data.total).toBe(1100);
    });

    it('keeps the order of a place or of survival, and shows the changes with the filter alone', async () => {
      await bench.readFiles(['cancer_cptac', LUNG]);
      const survival =
        'prognostic:Lung Adenocarcinoma,Lung Squamous Cell Carcinoma;Favorable - potential prognostic,Favorable - validated prognostic';
      answersWith(
        finding(
          { [`${ISLETS} AND ${UP}`]: [ALB, CEACAM5], [`${survival} AND ${UP}`]: [ALB, CEACAM5] },
          [cancerRow('ALB'), cancerRow('CEACAM5')],
        ),
      );
      const tumor_protein = { cancer: 'lung cancer', direction: 'up' } as const;
      const placed = await bench.call({ elevated_in: [ISLET_CELLS], tumor_protein });
      expect(placed.data.sorted_by).toContain('cell_type_rna value in Pancreatic islet cells');
      expect(placed.data.genes[0]?.tumor_protein).toHaveLength(2);
      const surviving = await bench.call({
        prognostic: { cancer: 'lung cancer', direction: 'favorable' },
        tumor_protein,
      });
      expect(surviving.data.sorted_by).toContain('log-rank p');
      expect(surviving.data.genes[0]?.tumor_protein).toHaveLength(2);

      const { data } = await bench.call({ genes: ['ALB'] });
      expect(data.genes[0]).not.toHaveProperty('tumor_protein');
    });

    describe('without its file', () => {
      const input = { tumor_protein: { cancer: 'lung cancer', direction: 'up' } } as const;

      it.each([
        ['is still loading', hangs, 'in 10 seconds'],
        ['could not be loaded', fails(404), 'in 60 seconds'],
      ])('is by symbol while it %s, and says so', async (state, reply, when) => {
        atlas.on(CPTAC_URL, reply);
        answersWith(finding({ [UP]: [SLC30A8, CEACAM5, ALB] }));
        const answer = answered(await bench.runWithDownload(input, CPTAC_URL)) as Answer;
        expect(symbolsOf(answer)).toEqual(['ALB', 'CEACAM5', 'SLC30A8']);
        expect(answer.data.sorted_by).toBe('gene symbol, A to Z');
        expect(answer.data.notice).toBe(
          `HPA's file of tumor protein changes ${state}, so these rows lack tumor_protein and are sorted by gene symbol, not by the largest change. Repeat the call ${when} for that order. Pages in different orders do not fit together: compare sorted_by.`,
        );
        for (const gene of answer.data.genes) expect(gene).not.toHaveProperty('tumor_protein');
        expectSameSurfaces(answer);
      });

      it('keeps an order that does not need it', async () => {
        atlas.on(CPTAC_URL, fails(404));
        answersWith(finding({ [UP]: [CEACAM5, ALB] }));
        const answer = answered(
          await bench.runWithDownload({ ...input, sort: 'specificity' }, CPTAC_URL),
        ) as Answer;
        expect(symbolsOf(answer)).toEqual(['ALB', 'CEACAM5']);
        expect(answer.data.sorted_by).toContain('tissue_rna specificity score');
        expect(answer.data.notice).toBe(
          "HPA's file of tumor protein changes could not be loaded, so these rows lack tumor_protein. Repeat the call in 60 seconds to get it.",
        );
      });
    });
  });

  describe('a list of genes', () => {
    it('is annotated in one request, with the names that led to each gene', async () => {
      answersWith(finding());
      const answer = await bench.call({
        genes: 'cyp3a4, P02768\nALB;SLC30A8, p21, XIST' as never,
        limit: 6,
      });
      expect(answer.data.genes.map(({ symbol, inputs }) => [symbol, inputs])).toEqual([
        ['ALB', ['P02768', 'ALB']],
        ['CYP3A4', ['cyp3a4']],
        ['SLC30A8', undefined],
      ]);
      expect(answer.data.genes[0]?.classes).toEqual([
        { source: 'tissue_rna', class: 'Tissue enriched', score: 134, elevated_in: ['liver'] },
        {
          source: 'cell_type_rna',
          class: 'Cell type enriched',
          score: 4,
          elevated_in: ['Hepatocytes'],
        },
      ]);
      expect(answer.data).toMatchObject({
        total: 3,
        applied_filters: 'genes (3 resolved)',
        sorted_by: 'gene symbol, A to Z',
        candidates: [
          {
            input: 'p21',
            matched_by: 'synonym',
            matches: [
              { symbol: 'CDKN1A', ensembl_id: 'ENSG00000124762' },
              { symbol: 'NSG1', ensembl_id: 'ENSG00000168824' },
              { symbol: 'TCEAL1', ensembl_id: 'ENSG00000172465' },
            ],
          },
        ],
        not_found: [{ input: 'XIST' }],
        notice:
          '"p21" names 3 genes; pass one of the Ensembl IDs in candidates. HPA holds protein-coding genes only and lists none under "XIST". Pass the gene symbol if you know it. To search gene names and descriptions, use hpa_search_genes with query.',
      });
      expect(sent()).toEqual([`external_id:${ALB},${CYP3A4},${SLC30A8}`]);
      expectSameSurfaces(answer);
    });

    it('that more than 20 genes share is a miss in every spelling, with a way to find them', async () => {
      answersWith(finding());
      const answer = await bench.call({ genes: ['ALB', 'novel protein', 'Novel Protein'] });
      expect(answer.data).toMatchObject({
        candidates: [],
        not_found: [
          { input: 'novel protein', nearest: [] },
          { input: 'Novel Protein', nearest: [] },
        ],
        notice:
          '"novel protein" and "Novel Protein" each fit more than 20 genes, too many to list. To search gene names and descriptions, use hpa_search_genes with query.',
      });
      expectSameSurfaces(answer);
    });

    it('that leads to no gene matches nothing, whatever else is asked', async () => {
      const answer = await bench.call({
        genes: ['XIST'],
        protein_class: ['Predicted membrane proteins'],
      });
      expect(answer.data).toMatchObject({ ...NO_GENES, total: 0, not_found: [{ input: 'XIST' }] });
      expect(answer.data).not.toHaveProperty('filter_counts');
      expect(answer.data.notice).toBe(
        'HPA holds protein-coding genes only and lists none under "XIST". Pass the gene symbol if you know it. To search gene names and descriptions, use hpa_search_genes with query. No entry in genes leads to one gene, so nothing matches.',
      );
      expect(answer.data.credit).toBe(HPA_CREDIT);
      expect(atlas.requests).toEqual([]);
      expectSameSurfaces(answer);
    });

    it('of 400 goes to HPA with the other filters, and a longer one is applied to its answer', async () => {
      const ids = [ALB, ...otherGenes(399)];
      const asOne = `${MEMBRANE} AND external_id:${ids.join(',')}`;
      answersWith(finding({ [asOne]: [ALB], [MEMBRANE]: [ALB, CYP3A4, SLC30A8] }));
      const short = await bench.call({
        genes: ids,
        protein_class: ['Predicted membrane proteins'],
      });
      expect(sent()).toEqual([asOne, `external_id:${ALB}`]);
      expect(symbolsOf(short)).toEqual(['ALB']);

      atlas.requests.length = 0;
      const long = await bench.call({
        genes: [...ids, SLC30A8],
        protein_class: ['Predicted membrane proteins'],
      });
      expect(sent()).toEqual([MEMBRANE, `external_id:${ALB},${SLC30A8}`]);
      // CYP3A4 is a membrane protein too, and not in the list.
      expect(symbolsOf(long)).toEqual(['ALB', 'SLC30A8']);
      expect(long.data.total).toBe(2);
      expect(long.data.applied_filters).toBe(
        'genes (401 resolved); protein_class "Predicted membrane proteins"',
      );
    });

    it('of 1,000 is read whole, 400 genes to a request, and one more is refused', async () => {
      const ids = otherGenes(1000);
      answersWith(finding({}, copiesOf('SLC30A8', ids)));
      const answer = await bench.call({ genes: ids, limit: 1000 });
      expect(answer.data.genes).toHaveLength(1000);
      expect(new Set(answer.data.genes.map(({ ensembl_id }) => ensembl_id))).toEqual(new Set(ids));
      expect(answer.data).not.toHaveProperty('next_offset');
      expect(answer.data).not.toHaveProperty('notice');
      expect(new Set(atlas.urls.map((url) => readSearch(url).genes.length))).toEqual(
        new Set([400, 200]),
      );

      const refused = await bench.fail({ genes: [...ids, ALB] });
      expect(refused.code).toBe(JsonRpcErrorCode.InvalidParams);
    });

    it('loses a gene that HPA no longer holds, which is reported and not counted', async () => {
      answersWith(finds({ ...ATLAS_TABLE, withoutGenes: [ALB] }));
      const answer = await bench.call({ genes: ['ALB', 'CYP3A4'] });
      expect(symbolsOf(answer)).toEqual(['CYP3A4']);
      expect(answer.data.total).toBe(1);
      expect(answer.data.not_found).toEqual([{ input: 'ALB', nearest: [] }]);
      expect(answer.data.notice).toContain('lists none under "ALB"');
      expectSameSurfaces(answer);
    });

    it('of which HPA holds none any more says no filter is to blame', async () => {
      answersWith(finds({ ...ATLAS_TABLE, withoutGenes: [ALB] }));
      const answer = await bench.call({
        genes: ['ALB'],
        value_limits: [{ source: 'tissue_rna', name: 'liver', min: 1 }],
      });
      expect(answer.data).toMatchObject({
        ...NO_GENES,
        total: 0,
        not_found: [{ input: 'ALB', nearest: [] }],
        notice:
          'HPA holds protein-coding genes only and lists none under "ALB". Pass the gene symbol if you know it. To search gene names and descriptions, use hpa_search_genes with query.',
      });
      expectSameSurfaces(answer);
    });
  });

  describe('a query', () => {
    const answersAnyGene = () =>
      answersWith((request) =>
        finding({}, copiesOf('SLC30A8', readSearch(request.url).genes))(request),
      );

    it('for insulin gives INS before the genes named after insulin', async () => {
      answersAnyGene();
      const answer = await bench.call({ query: 'insulin', limit: 5 });
      expect(symbolsOf(answer)).toEqual(['INS', 'IDE', 'IGF1', 'IGF1R', 'IGF2']);
      // Counted in the gene list with a plain pattern: 29 genes have a word that begins so.
      expect(answer.data).toMatchObject({
        total: 29,
        next_offset: 5,
        applied_filters: 'query "insulin"',
        sorted_by: 'relevance to query, best first, then gene symbol',
      });
      // The names are matched here, so only the page is read.
      expect(atlas.requests).toHaveLength(1);
      expectSameSurfaces(answer);
    });

    it.each([
      ['a curly quote and a hyphen that does not break', '“PD‑L1”', ['CD274']],
      ['an en dash', 'PD–L1', ['CD274']],
      ['a Greek letter', 'IFN‐γ', ['IFNG', 'IFNGR1', 'IFNGR2', 'IFI16']],
      ['curly primes', '3’‑phosphoadenosine 5’‑phosphosulfate', ['PAPSS1', 'PAPSS2']],
      ['an accent in one character', 'álbumin', ['ALB']],
      ['an accent in two characters', 'a\u0301lbumin', ['ALB']],
      ['line breaks and capitals', '  SOLUTE\ncarrier\tfamily 30 member 8 ', ['SLC30A8']],
    ])('pasted with %s finds what the plain one finds', async (_, query, symbols) => {
      answersAnyGene();
      const answer = await bench.call({ query });
      expect(symbolsOf(answer).toSorted()).toEqual(symbols.toSorted());
    });

    it('and a list leave the genes that are in both', async () => {
      const both = `${MEMBRANE} AND external_id:${SLC30A8}`;
      answersWith(finding({ [both]: [SLC30A8] }));
      const answer = await bench.call({
        query: 'solute carrier family 30',
        genes: ['ALB', 'ZNT8', 'ENSG00000164756'],
        protein_class: ['Predicted membrane proteins'],
      });
      expect(sent()[0]).toBe(both);
      expect(symbolsOf(answer)).toEqual(['SLC30A8']);
    });

    it('that finds nothing sends nothing, and says what to try', async () => {
      const one = await bench.call({ query: 'xyzzy' });
      expect(one.data).toMatchObject({
        ...NO_GENES,
        total: 0,
        notice:
          'No symbol, synonym, or description matches. If you know the gene symbol, an Ensembl ID, or a UniProt accession, pass it in genes.',
      });
      expectSameSurfaces(one);
      const several = await bench.call({ query: 'insulin xyzzy', location: 'annulus' });
      expect(several.data.notice).toBe(
        'No symbol, synonym, or description matches. If you know the gene symbol, an Ensembl ID, or a UniProt accession, pass it in genes. Every word of query has to match, so try fewer words.',
      );
      expect(several.data).not.toHaveProperty('filter_counts');
      expect(atlas.requests).toEqual([]);
    });

    it('that is one name says when the genes only have its parts', async () => {
      answersAnyGene();
      // HPA has it as ACTA2, under none of these words.
      const smooth = await bench.call({ query: '\u03b1-SMA' });
      expect(symbolsOf(smooth)).not.toContain('ACTA2');
      expect(smooth.data.total).toBeGreaterThan(0);
      expect(smooth.data.notice).toBe(
        'No gene has "\u03b1-SMA" as its symbol, a synonym, or its full name; these only have its parts. If you know the gene symbol, pass it in genes.',
      );
      expectSameSurfaces(smooth);
      // A synonym, the start of a symbol, one word, and several words.
      for (const query of ['PD-L1', 'NKX2-', 'kinase', 'insulin receptor']) {
        expect((await bench.call({ query })).data.notice, query).toBeUndefined();
      }
    });
  });

  describe('a value limit', () => {
    const inLiver = { source: 'tissue_rna', name: 'liver' } as const;

    it('alone reads every gene once, and keeps the ones within it, highest first', async () => {
      answersWith(finding({ [EVERY_GENE]: [ALB, CEACAM5, CYP3A4, OR4F5, SLC30A8] }));
      const answer = await bench.call({ value_limits: [{ ...inLiver, min: 0.2 }] });
      expect(atlas.urls.map((url) => readSearch(url).columns)[0]).toEqual(['eg', 't_RNA_liver']);
      expect(sent()).toEqual([EVERY_GENE, `external_id:${ALB},${CYP3A4},${CEACAM5}`]);
      expect(answer.data.genes.map(({ symbol, values }) => [symbol, values[0]?.value])).toEqual([
        ['ALB', 198523.8],
        ['CYP3A4', 3367.1],
        ['CEACAM5', 0.2],
      ]);
      expect(answer.data).toMatchObject({
        total: 3,
        applied_filters: 'value_limits "liver" min 0.2 (tissue_rna)',
        sorted_by:
          'tissue_rna value in liver, highest first; genes without one last, then gene symbol',
      });
      expectSameSurfaces(answer);
    });

    it('holds at its bounds, a ceiling of zero included', async () => {
      answersWith(finding({ [EVERY_GENE]: [ALB, CEACAM5, CYP3A4, OR4F5, SLC30A8] }));
      const within = async (limit: { max?: number; min?: number }) =>
        symbolsOf(await bench.call({ value_limits: [{ ...inLiver, ...limit }] }));
      expect(await within({ max: 0 })).toEqual(['OR4F5', 'SLC30A8']);
      expect(await within({ min: 0.2, max: 3367.1 })).toEqual(['CYP3A4', 'CEACAM5']);
      expect(await within({ min: 0.3, max: 3367 })).toEqual([]);
    });

    it('leaves out genes HPA did not measure there, and counts them', async () => {
      answersWith(finding());
      const answer = await bench.call({
        genes: ['ALB', 'CEACAM5', 'CYP3A4', 'SLC30A8'],
        value_limits: [{ source: 'tissue_protein_ms', name: 'liver', max: 200_000_000 }],
      });
      expect(answer.data.genes.map(({ symbol, values }) => [symbol, values])).toEqual([
        [
          'CYP3A4',
          [{ source: 'tissue_protein_ms', name: 'liver', value: 110494763.1, unit: 'intensity' }],
        ],
        [
          'CEACAM5',
          [{ source: 'tissue_protein_ms', name: 'liver', value: 573496.9, unit: 'intensity' }],
        ],
      ]);
      // ALB is over the ceiling. SLC30A8 has no value at all.
      expect(answer.data.total).toBe(2);
      expect(answer.data.unmeasured_excluded).toBe(1);
      expectSameSurfaces(answer);
    });

    it('on staining compares levels by their order', async () => {
      answersWith(finding());
      const genes = ['ALB', 'CEACAM5', 'CYP3A4', 'SLC30A8'];
      const stainedLiver = { source: 'tissue_protein_ihc', name: 'liver' } as const;
      const weak = await bench.call({
        genes,
        value_limits: [{ ...stainedLiver, max_level: 'low' }],
      });
      expect(weak.data.genes.map(({ symbol, values }) => [symbol, values])).toEqual([
        [
          'CEACAM5',
          [
            {
              source: 'tissue_protein_ihc',
              name: 'liver',
              level: 'low',
              unit: 'staining level',
            },
          ],
        ],
        ['ALB', [expect.objectContaining({ level: 'not_detected' })]],
        ['SLC30A8', [expect.objectContaining({ level: 'not_detected' })]],
      ]);
      expect(weak.data.sorted_by).toBe(
        'tissue_protein_ihc level in liver, highest first; genes without one last, then gene symbol',
      );
      expectSameSurfaces(weak);
      const strong = await bench.call({
        genes,
        value_limits: [{ ...stainedLiver, min_level: 'medium' }],
      });
      expect(symbolsOf(strong)).toEqual(['CYP3A4']);
    });

    it('on a group of tissues counts the highest of them', async () => {
      answersWith(finding());
      const answer = await bench.call({
        genes: ['ALB', 'CEACAM5', 'CYP3A4', 'SLC30A8'],
        value_limits: [{ source: 'tissue_rna', name: 'intestine', min: 2.2 }],
      });
      // Colon for CEACAM5 and ALB, small intestine for CYP3A4.
      expect(answer.data.genes.map(({ symbol, values }) => [symbol, values])).toEqual([
        ['CEACAM5', [{ source: 'tissue_rna', name: 'Intestine', value: 920.3, unit: 'nTPM' }]],
        ['CYP3A4', [{ source: 'tissue_rna', name: 'Intestine', value: 754.5, unit: 'nTPM' }]],
        ['ALB', [{ source: 'tissue_rna', name: 'Intestine', value: 2.2, unit: 'nTPM' }]],
      ]);
      expectSameSurfaces(answer);
    });

    it('with a lower bound sets the order before one that has only a ceiling', async () => {
      answersWith(finding());
      const answer = await bench.call({
        genes: ['ALB', 'CEACAM5', 'CYP3A4', 'SLC30A8'],
        value_limits: [
          { source: 'tissue_rna', name: 'heart muscle', max: 10 },
          { source: 'tissue_rna', name: 'pancreas', min: 1 },
        ],
      });
      expect(symbolsOf(answer)).toEqual(['ALB', 'SLC30A8', 'CYP3A4']);
      expect(answer.data.sorted_by).toContain('tissue_rna value in pancreas');
      expect(answer.data.genes[0]?.values).toEqual([
        { source: 'tissue_rna', name: 'heart muscle', value: 7.3, unit: 'nTPM' },
        { source: 'tissue_rna', name: 'pancreas', value: 1480.5, unit: 'nTPM' },
      ]);
    });

    describe('beside a query', () => {
      const [RAD52, GENE_OF_NO_PROTEIN] = ['ENSG00000002016', ALB];
      const holdsTwoGenes = () =>
        answersWith((request) => {
          const { genes, search } = readSearch(request.url);
          const ids = search === EVERY_GENE ? [RAD52, GENE_OF_NO_PROTEIN] : genes;
          return finding({ [EVERY_GENE]: ids }, copiesOf('CYP3A4', ids))(request);
        });

      it('is checked by gene for up to 2,000 names', async () => {
        holdsTwoGenes();
        // 684 genes have a word that begins with kinase.
        const kinases = await bench.call({
          query: 'kinase',
          value_limits: [{ ...inLiver, min: 1 }],
        });
        expect(kinases.data.total).toBe(684);
        expect(atlas.urls.slice(0, 2).map((url) => readSearch(url).genes.length)).toEqual([
          400, 284,
        ]);
      });

      it('is checked in one answer for more names', async () => {
        holdsTwoGenes();
        // 4,447 genes have a word that begins with protein.
        const proteins = await bench.call({
          query: 'protein',
          value_limits: [{ ...inLiver, min: 1 }],
        });
        expect(sent()).toEqual([EVERY_GENE, `external_id:${RAD52}`]);
        expect(symbolsOf(proteins)).toEqual(['RAD52']);
      });
    });
  });

  describe('the order', () => {
    const genes = ['ALB', 'CEACAM5', 'CYP3A4', 'OR4F5', 'SLC30A8'];

    it('by specificity is that of tissues without a place, and shows the scores', async () => {
      answersWith(finding());
      const answer = await bench.call({ genes, sort: 'specificity', show_classes: ['cancer_rna'] });
      expect(
        answer.data.genes.map(({ symbol, classes }) => [
          symbol,
          classes.find(({ source }) => source === 'tissue_rna')?.score,
        ]),
      ).toEqual([
        ['ALB', 134],
        ['CEACAM5', 5],
        ['CYP3A4', 4],
        ['SLC30A8', 4],
        ['OR4F5', undefined],
      ]);
      expect(answer.data.sorted_by).toBe(
        'tissue_rna specificity score, highest first; genes without one last, then gene symbol',
      );
      expect(answer.data.credit).toContain('doi:10.1126/science.aan2507');
      expectSameSurfaces(answer);
    });

    it('by specificity follows the place of a filter', async () => {
      answersWith(finding({ [ISLETS]: [ALB, CYP3A4, SLC30A8] }));
      const answer = await bench.call({ elevated_in: [ISLET_CELLS], sort: 'specificity' });
      // Among cell types CYP3A4 has 64, SLC30A8 5, and ALB 4.
      expect(symbolsOf(answer)).toEqual(['CYP3A4', 'SLC30A8', 'ALB']);
      expect(answer.data.sorted_by).toContain('cell_type_rna specificity score');
    });

    it.each([
      [
        { sort: 'value' },
        'sort value needs a place in elevated_in or value_limits, so genes are sorted by symbol.',
      ],
      [{ sort: 'relevance' }, 'sort relevance needs query, so genes are sorted by symbol.'],
      [{ sort: 'survival' }, 'sort survival needs prognostic, so genes are sorted by symbol.'],
      [
        { sort: 'tumor_protein' },
        'sort tumor_protein needs the tumor_protein filter, so genes are sorted by symbol.',
      ],
    ] as const)('falls back to symbols for %o, and says so', async (sort, notice) => {
      answersWith(finding());
      const { data } = await bench.call({ genes, ...sort });
      expect(data.sorted_by).toBe('gene symbol, A to Z');
      expect(data.notice).toBe(notice);
    });

    it('of a source that has classes and no values is by symbol, with a way to rank', async () => {
      const search = 'cancer_category_rna:Liver Hepatocellular Carcinoma;Cancer enriched';
      answersWith(finding({ [search]: [CYP3A4, ALB] }));
      const answer = await bench.call({
        elevated_in: [{ source: 'cancer_rna', name: 'liver cancer', level: 'enriched' }],
      });
      expect(symbolsOf(answer)).toEqual(['ALB', 'CYP3A4']);
      expect(answer.data.genes[0]?.values).toEqual([]);
      expect(answer.data.sorted_by).toBe('gene symbol, A to Z');
      expect(answer.data.notice).toMatch(
        /^cancer_rna has classes and no values, so genes are sorted by symbol\. .*pass sort specificity\.$/,
      );
      expectSameSurfaces(answer);
    });

    it('is the same on every page, and the pages hold every gene once', async () => {
      answersWith(finding());
      const pages = [];
      let offset: number | undefined = 0;
      while (offset !== undefined) {
        const { data }: Answer = await bench.call({ genes, sort: 'specificity', limit: 2, offset });
        expect(data.total).toBe(5);
        pages.push(data.genes.map(({ symbol }) => symbol));
        offset = data.next_offset;
      }
      expect(pages).toEqual([['ALB', 'CEACAM5'], ['CYP3A4', 'SLC30A8'], ['OR4F5']]);
    });

    it('goes on past the last gene with no rows, and says how many there are', async () => {
      answersWith(finding());
      const answer = await bench.call({ genes, offset: 5 });
      expect(answer.data).toMatchObject({
        ...NO_GENES,
        total: 5,
        notice: 'offset 5 is past the end: the total is 5.',
        credit: HPA_CREDIT,
      });
      expect(answer.data).not.toHaveProperty('next_offset');
      expect(atlas.requests).toEqual([]);
      expectSameSurfaces(answer);
    });
  });

  describe('a notice', () => {
    it('says that location_role needs a location', async () => {
      answersWith(finding());
      const { data } = await bench.call({ genes: ['ALB'], location_role: 'main' });
      expect(data.notice).toBe('location_role needs location, so it was not applied.');
      expect(data.applied_filters).toBe('genes (1 resolved)');
    });

    it('names what advanced_query holds that was not checked', async () => {
      answersWith(finding({ 'gene_name:ALB': [ALB] }));
      const answer = await bench.call({ advanced_query: 'gene_name:ALB' });
      expect(symbolsOf(answer)).toEqual(['ALB']);
      expect(answer.data.notice).toBe(
        'gene_name takes any text here, so "ALB" was not checked. HPA answers a value it doesn\'t know with no genes.',
      );
      expectSameSurfaces(answer);
    });

    it('counts genes that the gene list of the release lacks', async () => {
      const unknown = atlasRow('ALB', { Ensembl: 'ENSG00000999999', Gene: 'NEW1' });
      answersWith(
        finding({ [MEMBRANE]: [CYP3A4, 'ENSG00000999999'] }, [atlasRow('CYP3A4'), unknown]),
      );
      const answer = await bench.call({ protein_class: ['Predicted membrane proteins'] });
      expect(symbolsOf(answer)).toEqual(['CYP3A4']);
      expect(answer.data.total).toBe(1);
      expect(answer.data.notice).toBe(
        "HPA's answer holds genes that are not in the gene list of release 26.0 (1). They are left out.",
      );
    });

    it('says that a limit over 1,000 was lowered', async () => {
      const ids = otherGenes(1);
      answersWith(finding({}, copiesOf('SLC30A8', ids)));
      const { data } = await bench.call({ genes: ids, limit: 1001 });
      expect(data.notice).toBe(
        'limit was 1,001; this tool returns at most 1,000 per call. If the answer has a next_offset, pass it to continue.',
      );
      expect((await bench.call({ genes: ids, limit: 1000 })).data).not.toHaveProperty('notice');
    });
  });

  describe('without a match', () => {
    const none = finding({ [`${ISLETS} AND ${MEMBRANE}`]: [] });
    const membraneOfIslets = {
      elevated_in: [ISLET_CELLS],
      protein_class: ['Predicted membrane proteins'],
    };

    it('of one filter says so without asking again', async () => {
      answersWith(finding({ [ANNULUS]: [] }));
      const answer = await bench.call({ location: 'annulus' });
      expect(answer.data).toEqual({
        ...NO_GENES,
        total: 0,
        filter_counts: [{ filter: 'location "Annulus"', count: 0 }],
        applied_filters: 'location "Annulus"',
        sorted_by: 'gene symbol, A to Z',
        notice: 'No gene matches location "Annulus" at all. Drop it.',
        release: RELEASE_LINE,
        credit: HPA_CREDIT,
      });
      expect(atlas.requests).toHaveLength(1);
      expectSameSurfaces(answer);
    });

    it('of all filters together counts each one', async () => {
      answersWith(counting({ [ISLETS]: 94, [MEMBRANE]: 5573 }, none));
      const answer = await bench.call(membraneOfIslets);
      expect(answer.data.filter_counts).toEqual([
        { filter: 'elevated_in "Pancreatic islet cells" (cell_type_rna, any level)', count: 94 },
        { filter: 'protein_class "Predicted membrane proteins"', count: 5573 },
      ]);
      expect(answer.data.notice).toBe(
        '94 genes match elevated_in and 5,573 match protein_class, but none match both. Relax the smallest filter first.',
      );
      expect(atlas.requests.map(({ method }) => method)).toEqual(['GET', 'HEAD', 'HEAD']);
      expectSameSurfaces(answer);
    });

    it('of a narrow level offers any level, in place of dropping a filter that finds nothing', async () => {
      const enriched = 'cell_type_category_rna:Pancreatic islet cells;Cell type enriched';
      const input = {
        ...membraneOfIslets,
        elevated_in: [{ ...ISLET_CELLS, level: 'enriched' as const }],
      };
      const together = finding({ [`${enriched} AND ${MEMBRANE}`]: [] });
      answersWith(counting({ [enriched]: 12, [MEMBRANE]: 5573 }, together));
      expect((await bench.call(input)).data.notice).toBe(
        '12 genes match elevated_in and 5,573 match protein_class, but none match both. Relax the smallest filter first. Repeat with level any.',
      );

      // The counts of the first call are kept, so another filter is asked for.
      answersWith(counting({ [enriched]: 12 }, findingNothing));
      const { data } = await bench.call({
        elevated_in: [{ ...ISLET_CELLS, level: 'enriched' }],
        location: 'annulus',
      });
      expect(data.notice).toBe('No gene matches location "Annulus" at all. Drop it.');

      answersWith(finding({ 'cell_type_category_rna:Oocytes;Cell type enriched': [] }));
      const narrow = await bench.call({
        elevated_in: [{ source: 'cell_type_rna', name: 'oocytes', level: 'enriched' }],
      });
      expect(narrow.data.notice).toBe(
        'No gene matches elevated_in "Oocytes" (cell_type_rna, enriched) at all. Repeat with level any.',
      );
    });

    it('tells filters of one kind apart by what they ask', async () => {
      const oocytes = ISLETS.replace('Pancreatic islet cells', 'Oocytes');
      answersWith(
        counting({ [ISLETS]: 94, [oocytes]: 1 }, finding({ [`${ISLETS} AND ${oocytes}`]: [] })),
      );
      const { data } = await bench.call({
        elevated_in: [ISLET_CELLS, { source: 'cell_type_rna', name: 'oocytes' }],
      });
      expect(data.notice).toBe(
        '94 genes match elevated_in "Pancreatic islet cells" (cell_type_rna, any level) and 1 matches elevated_in "Oocytes" (cell_type_rna, any level), but none match both. Relax the smallest filter first.',
      );
    });

    it('counts the names it matched itself without asking HPA', async () => {
      answersWith(counting({ [ANNULUS]: 50 }, findingNothing));
      const answer = await bench.call({ query: 'insulin', location: 'annulus' });
      expect(sent()[0]).toMatch(/^subcell_location:Annulus AND external_id:ENSG\d+(,ENSG\d+){28}$/);
      expect(sent().slice(1)).toEqual([ANNULUS]);
      expect(answer.data.filter_counts).toEqual([
        { filter: 'query "insulin"', count: 29 },
        { filter: 'location "Annulus"', count: 50 },
      ]);
      expect(answer.data.notice).toBe(
        '29 genes match query and 50 match location, but none match both. Relax the smallest filter first.',
      );
    });

    it('of a query within a list sends nothing', async () => {
      const answer = await bench.call({ query: 'insulin', genes: ['ALB'] });
      expect(answer.data.notice).toBe(
        '29 genes match query and 1 matches genes, but none match both. Relax the smallest filter first.',
      );
      expect(atlas.requests).toEqual([]);
      expectSameSurfaces(answer);
    });

    it('counts at most six filters', async () => {
      answersWith((request) => (request.method === 'HEAD' ? countsTo(7) : findingNothing)(request));
      const answer = await bench.call({
        protein_class: [
          'Predicted membrane proteins',
          'Transporters',
          'Enzymes',
          'Plasma proteins',
          'Transcription factors',
        ],
        location: 'annulus',
        secreted_to: 'blood',
      });
      expect(atlas.requests.filter(({ method }) => method === 'HEAD')).toHaveLength(6);
      expect(answer.data.filter_counts).toHaveLength(6);
      expect(answer.data.notice).toBe(
        'No gene matches all of these filters together. Relax one and repeat the call.',
      );
    });

    it.each([
      ['fails', fails(503)],
      ['hangs', hangs],
    ])('stands without the counts after one that %s', async (_, reply) => {
      const startedAt = Date.now();
      const three = `${ISLETS} AND ${MEMBRANE} AND ${ANNULUS}`;
      answersWith(counting({ [ISLETS]: 94, [MEMBRANE]: reply }, finding({ [three]: [] })));
      const answer = await bench.call({ ...membraneOfIslets, location: 'annulus' });
      expect(answer.data.filter_counts).toEqual([
        { filter: 'elevated_in "Pancreatic islet cells" (cell_type_rna, any level)', count: 94 },
      ]);
      expect(answer.data.notice).toBe(
        'No gene matches all of these filters together. Relax one and repeat the call.',
      );
      // The next count was not tried.
      expect(sent()).not.toContain(ANNULUS);
      expect(Date.now() - startedAt).toBeLessThan(50_000);
      expectSameSurfaces(answer);
    });

    it('counts nothing with under 15 seconds left', async () => {
      answersWith(delayed(18_000, fails(503)), delayed(18_000, none));
      const answer = await bench.call(membraneOfIslets);
      expect(atlas.requests.map(({ method }) => method)).toEqual(['GET', 'GET']);
      expect(answer.data).not.toHaveProperty('filter_counts');
      expect(answer.data.notice).toBe(
        'No gene matches all of these filters together. Relax one and repeat the call.',
      );
      expectSameSurfaces(answer);
    });

    it('is the cancellation when the caller leaves during the counts', async () => {
      answersWith(counting({ [ISLETS]: hangs }, none));
      const caller = new AbortController();
      const call = bench.start(membraneOfIslets, { signal: caller.signal });
      await advanceUntil(() => atlas.requests.some(({ method }) => method === 'HEAD'));
      caller.abort(new Error('The user pressed stop.'));
      expect(await settle(call)).toMatchObject({
        code: JsonRpcErrorCode.RequestCancelled,
        message: 'The user pressed stop.',
      });
    });
  });

  describe('without a match within the value limits', () => {
    const membranes = { protein_class: ['Predicted membrane proteins'] };
    const inLiver = { source: 'tissue_rna', name: 'liver' } as const;
    const found = (...ids: string[]) => answersWith(finding({ [MEMBRANE]: ids }));

    it('names the limit every gene failed and the gene that came closest', async () => {
      found(ALB, CYP3A4);
      const answer = await bench.call({
        ...membranes,
        value_limits: [{ source: 'tissue_rna', name: 'heart muscle', max: 0 }],
      });
      expect(answer.data).toEqual({
        ...NO_GENES,
        total: 0,
        applied_filters:
          'protein_class "Predicted membrane proteins"; value_limits "heart muscle" max 0 (tissue_rna)',
        sorted_by:
          'tissue_rna value in heart muscle, highest first; genes without one last, then gene symbol',
        notice:
          '2 genes passed the other filters; every one failed heart muscle max 0. The lowest was 0.1 nTPM (CYP3A4).',
        release: RELEASE_LINE,
        credit: HPA_CREDIT,
      });
      expect(atlas.requests).toHaveLength(1);
      expectSameSurfaces(answer);
    });

    it.each([
      [
        'a floor',
        [{ ...inLiver, min: 5000 }],
        [CEACAM5, CYP3A4],
        '2 genes passed the other filters; every one failed liver min 5000. The highest was 3367.1 nTPM (CYP3A4).',
      ],
      [
        'a range',
        [{ ...inLiver, min: 1, max: 1000 }],
        [ALB, SLC30A8],
        '2 genes passed the other filters; every one failed liver min 1 and max 1000. The nearest was 0 nTPM (SLC30A8).',
      ],
      [
        'a level',
        [{ source: 'tissue_protein_ihc', name: 'pancreas', min_level: 'low' }],
        [CYP3A4, ALB],
        '2 genes passed the other filters; every one failed pancreas min_level low. The highest was not detected (ALB).',
      ],
      [
        'several limits of which one stops every gene',
        [
          { ...inLiver, max: 1 },
          { source: 'tissue_rna', name: 'heart muscle', min: 100 },
        ],
        [ALB, SLC30A8],
        '2 genes passed the other filters; every one failed heart muscle min 100 (tissue_rna). The highest was 7.3 nTPM (ALB).',
      ],
      [
        'several limits of which none stops every gene',
        [
          { ...inLiver, max: 1 },
          { source: 'tissue_rna', name: 'heart muscle', min: 1 },
        ],
        [ALB, SLC30A8],
        '2 genes passed the other filters, and none met every limit: 1 failed liver max 1 (tissue_rna) and 1 failed heart muscle min 1 (tissue_rna).',
      ],
      [
        'a place some genes were not measured in',
        [{ source: 'tissue_protein_ms', name: 'liver', max: 1 }],
        [CEACAM5, CYP3A4, SLC30A8],
        '3 genes passed the other filters; all 2 that were measured failed liver max 1. The lowest was 573496.9 intensity (CEACAM5).',
      ],
      [
        'a place no gene was measured in',
        [{ source: 'tissue_protein_ms', name: 'liver', max: 1 }],
        [SLC30A8],
        '1 gene passed the other filters, and HPA measured none of them in liver.',
      ],
    ] as const)('tells how %s left nothing', async (_, limits, ids, notice) => {
      found(...ids);
      const answer = await bench.call({ ...membranes, value_limits: [...limits] });
      expect(answer.data.total).toBe(0);
      expect(answer.data.notice).toBe(notice);
      expect(answer.data).not.toHaveProperty('filter_counts');
      expectSameSurfaces(answer);
    });

    it('counts all genes when the limit is the only filter', async () => {
      answersWith(finding({ [EVERY_GENE]: [ALB, CYP3A4, OR4F5] }));
      const { data } = await bench.call({ value_limits: [{ ...inLiver, min: 1_000_000 }] });
      expect(data.notice).toBe(
        'HPA holds 3 genes; every one failed liver min 1000000. The highest was 198523.8 nTPM (ALB).',
      );
    });
  });

  describe('a mistake in the input', () => {
    const limitError = {
      code: JsonRpcErrorCode.ValidationError,
      reason: 'bad_value_limit',
      recovery:
        'Give min or max for a numeric source, or min_level or max_level for tissue_protein_ihc, with the lower bound first, and repeat the call.',
    };
    const liver = { source: 'tissue_rna', name: 'liver' };
    const stained = { source: 'tissue_protein_ihc', name: 'liver' };

    it.each([
      ['nothing', {}],
      ['blanks', { query: ' ', genes: ['', ' '], location: '', elevated_in: [{}], keyword: {} }],
      ['only what shapes the answer', { sort: 'gene', limit: 5, show_classes: ['cancer_rna'] }],
    ])('of %s is no filter', async (_, input) => {
      const failure = await bench.fail(input);
      expect(failure).toMatchObject({
        code: JsonRpcErrorCode.ValidationError,
        reason: 'no_filter',
        message: 'No filter was given.',
        recovery:
          'Pass query, genes, elevated_in, or another filter. hpa_list_reference with topic sources lists what elevated_in accepts.',
      });
      expect(failure.text).toContain('hpa_list_reference with topic sources');
    });

    it.each([
      ['no bound', liver, 'has no bound. Give min or max.'],
      ['a floor over its ceiling', { ...liver, min: 5, max: 1 }, 'has min 5 above max 1.'],
      ['levels for RNA', { ...liver, max_level: 'low' }, 'takes min and max in nTPM.'],
      ['numbers for staining', { ...stained, max: 1 }, 'takes min_level and max_level:'],
      ['no level', stained, 'has no bound. Give min_level or max_level.'],
      [
        'levels the wrong way round',
        { ...stained, min_level: 'high', max_level: 'low' },
        'has min_level high above max_level low.',
      ],
    ])('is a value limit with %s', async (_, limit, problem) => {
      const failure = await bench.fail({ value_limits: [limit] });
      expect(failure).toMatchObject(limitError);
      expect(failure.message).toContain(problem);
      expect(failure.text).toContain(limitError.recovery);
      expect(atlas.requests).toEqual([]);
    });

    const unknownName =
      'Call hpa_list_reference with the topic named in this error, pass one of its values, and repeat the call.';
    it.each([
      [
        { elevated_in: [{ source: 'cell_type_rna', name: 'beta cells' }] },
        'elevated_in',
        'cell_types',
      ],
      [{ value_limits: [{ ...liver, name: 'livr', min: 1 }] }, 'value_limits', 'tissues'],
      [{ protein_class: ['Kinasez'] }, 'protein_class', 'protein_classes'],
      [{ location: 'plasma mebrane' }, 'location', 'locations'],
    ])('is an unknown name: %o', async (input, field, topic) => {
      const failure = await bench.fail(input);
      expect(failure).toMatchObject({
        code: JsonRpcErrorCode.ValidationError,
        reason: 'unknown_name',
        recovery: unknownName,
        data: { field, topic },
      });
      // What the recovery calls named is in the text a client shows.
      expect(failure.text).toContain(`topic ${topic}`);
      expect(atlas.requests).toEqual([]);
    });

    it('sends someone who asks single-cell data for beta cells to the filter that has them', async () => {
      const { message } = await bench.fail({
        elevated_in: [{ source: 'cell_type_rna', name: 'beta cells' }],
      });
      expect(message).toContain('Pancreatic islet cells is the nearest');
      expect(message).toContain(
        'stained_cell_type { tissue: "Pancreas", cell_type: "Beta cells" }',
      );
    });

    it.each([
      [{ prognostic: { cancer: 'lymphoma' } }, 'no survival results for lymphoma', 'melanoma'],
      [
        { prognostic: { cancer: 'melanoma', validated_only: true } },
        'no validation cohorts for melanoma',
        'renal cancer',
      ],
      [
        { tumor_protein: { cancer: 'breast cancer' } },
        'no comparisons of tumor and normal protein for breast cancer',
        'lung cancer',
      ],
    ])('is a cancer the data of a filter does not cover: %o', async (input, gap, covered) => {
      const failure = await bench.fail(input);
      expect(failure).toMatchObject({
        code: JsonRpcErrorCode.ValidationError,
        reason: 'cancer_not_covered',
        recovery:
          'Repeat the call with a cancer listed in this error, or without this filter. For genes you already have, hpa_get_cancer_evidence reads every dataset that covers this cancer.',
      });
      expect(failure.text).toContain(gap);
      expect(failure.text).toContain(covered);
    });

    it.each([
      ['chromosme:4', 'Did you mean chromosome?'],
      ['chromosome:4 OR chromosome:7', 'joins fields with OR'],
      ['sort_by:tissue', 'sort_by'],
      ['chromosome:99', '99'],
    ])('is an advanced_query of %s', async (query, problem) => {
      const failure = await bench.fail({ advanced_query: query });
      expect(failure).toMatchObject({
        code: JsonRpcErrorCode.ValidationError,
        reason: 'bad_query',
        recovery:
          'Call hpa_list_reference with topic search_fields for the accepted fields and values, then repeat the call. Use commas for alternatives inside one field.',
      });
      expect(failure.message).toContain(problem);
    });

    it('is a list or text over its length', async () => {
      const elevated = Array.from({ length: 6 }, () => ISLET_CELLS);
      const limits = Array.from({ length: 11 }, (_, min) => ({ ...liver, min }));
      for (const input of [
        { elevated_in: elevated },
        { value_limits: limits },
        { protein_class: ['a', 'b', 'c', 'd', 'e', 'f'] },
        { query: 'a'.repeat(201) },
        { query: 'insulin', limit: 0 },
        { query: 'insulin', offset: -1 },
        { query: 'insulin', typo: true },
        { elevated_in: [{ source: 'tissue_rna_gtex', name: 'liver' }] },
        { value_limits: [{ source: 'cell_line_rna', name: 'Hep-G2', min: 1 }] },
      ]) {
        expect((await bench.fail(input)).code, JSON.stringify(input)).toBe(
          JsonRpcErrorCode.InvalidParams,
        );
      }
    });
  });

  describe('a failure of HPA', () => {
    const input = { protein_class: ['Predicted membrane proteins'] };
    const down = {
      code: JsonRpcErrorCode.ServiceUnavailable,
      reason: 'upstream_unavailable',
      recovery:
        'Wait a minute and repeat this same call. If it fails again, tell the user that the Human Protein Atlas is not answering.',
    };

    it.each([
      ['an error', fails(503), down, 'HTTP 503', 3],
      ['a body that is cut off', sends('[{"Gene":"ALB","Ens'), down, 'a cut-off answer', 3],
      ['a web page', sends('<!DOCTYPE html><html></html>'), down, 'a web page instead of data', 3],
      [
        'a limit on requests',
        fails(429, { 'retry-after': '120' }),
        {
          code: JsonRpcErrorCode.RateLimited,
          reason: 'upstream_busy',
          recovery: 'Wait the seconds in retryAfter, then repeat this same call.',
          data: { retryAfter: 120 },
        },
        'in 120 seconds',
        1,
      ],
      [
        'silence',
        hangs,
        {
          code: JsonRpcErrorCode.Timeout,
          reason: 'deadline_exceeded',
          recovery:
            'Repeat this same call. Parts already read are kept, so it continues from there.',
        },
        'what was already read is kept',
        2,
      ],
      [
        'a refusal of a search this server wrote',
        fails(400),
        {
          code: JsonRpcErrorCode.SerializationError,
          reason: 'upstream_changed',
          recovery:
            'Tell the user to check for a newer version of this server. hpa_list_reference with topic data_status shows the release in use.',
        },
        'HTTP 400',
        1,
      ],
    ])('to search, by %s, is an error', async (_, reply, failure, detail, requests) => {
      answersWith(reply);
      const found = await bench.fail(input);
      expect(found).toMatchObject(failure);
      expect(found.message).toContain(detail);
      expect(found.text).toContain(failure.recovery);
      expect(atlas.requests).toHaveLength(requests);
    });

    it('that passes is retried, and leaves no trace', async () => {
      const found = finding({ [MEMBRANE]: [CYP3A4] });
      answersWith(sends('[{"Gene":"CYP3'), fails(502), found);
      const answer = await bench.call(input);
      expect(symbolsOf(answer)).toEqual(['CYP3A4']);
      expect(answer.data).not.toHaveProperty('notice');
      expect(answer.text).not.toContain('502');
    });

    it('to take advanced_query is for the caller to fix', async () => {
      answersWith(fails(400));
      const failure = await bench.fail({ advanced_query: 'chromosome:4' });
      expect(failure).toMatchObject({
        code: JsonRpcErrorCode.ValidationError,
        reason: 'query_refused',
        recovery: 'Shorten or remove advanced_query, or remove filters, then repeat the call.',
      });
      expect(failure.message).toContain('HTTP 400');
    });

    it('to send a column is named, and costs only that column', async () => {
      answersWith(
        finds({
          ...ATLAS_TABLE,
          matches: { [MEMBRANE]: [CYP3A4] },
          withoutHeaders: ['Reliability (IF)'],
        }),
      );
      const answer = await bench.call(input);
      const [gene] = answer.data.genes;
      expect(gene?.main_locations).toEqual(['Cytosol']);
      expect(gene).not.toHaveProperty('location_reliability');
      expect(answer.data.notice).toBe(
        'The Human Protein Atlas no longer sends "Reliability (IF)", so this answer lacks it.',
      );
      expectSameSurfaces(answer);
    });

    it('to send the page fails the call, which goes on from there when repeated', async () => {
      const found = finding({ [MEMBRANE]: [CYP3A4] });
      answersWith(found, hangs);
      expect(await bench.fail(input)).toMatchObject({ reason: 'deadline_exceeded' });
      expect(sent()[0]).toBe(MEMBRANE);

      atlas.requests.length = 0;
      answersWith(found);
      expect(symbolsOf(await bench.call(input))).toEqual(['CYP3A4']);
      expect(sent()).toEqual([`external_id:${CYP3A4}`]);
    });

    it('is not what a caller who leaves is told', async () => {
      answersWith(hangs);
      const caller = new AbortController();
      const call = bench.start(input, { signal: caller.signal });
      await advanceUntil(() => atlas.requests.length > 0);
      caller.abort(new Error('The user pressed stop.'));
      expect(await settle(call)).toMatchObject({
        code: JsonRpcErrorCode.RequestCancelled,
        message: 'The user pressed stop.',
      });
      await flush();
      expect(atlas.requests[0]?.signal.aborted).toBe(true);
    });
  });

  it('is run again, whole, when HPA moves to another release during the call', async () => {
    const colonEnriched = 'tissue_category_rna:Intestine;Tissue enriched';
    const before = finding({ [colonEnriched]: [SLC30A8, CEACAM5] });
    const after = finding({ [colonEnriched]: [CEACAM5] }, [
      atlasRow('CEACAM5', { 'Tissue RNA - colon [nTPM]': '900.0' }),
    ]);
    answersWith(before, before, after);
    bench.publish(SAVED_RELEASE);
    const answer = answered(
      await finishOnNewRelease(
        atlas,
        SAVED_RELEASE.version,
        bench.start({
          elevated_in: [{ source: 'tissue_rna', name: 'colon', level: 'enriched' }],
          show_classes: ['tissue_rna'],
          limit: 5000,
        }),
      ),
    ) as Answer;
    expect(
      answer.data.genes.map(({ symbol, values, page_url }) => [symbol, values[0]?.value, page_url]),
    ).toEqual([['CEACAM5', 900, 'https://v27.proteinatlas.org/ENSG00000105388-CEACAM5']]);
    expect(answer.data.total).toBe(1);
    expect(answer.data.release).toBe('27.0, 2027-05-05');
    expect(answer.data.credit).toContain('v27.proteinatlas.org');
    expect(answer.data.credit).not.toContain('v26');
    const { notice = '' } = answer.data;
    for (const once of [
      'moved to release 27.0 during this call',
      'limit was 5,000',
      'HPA classes colon under Intestine',
    ]) {
      expect(notice.split(once), once).toHaveLength(2);
    }
    for (const label of ['**Notice:**', '**Credit:**', '**Filters:**', '**Sorted by:**']) {
      expect(answer.text.split(label), label).toHaveLength(2);
    }
    expectSameSurfaces(answer);
  });
});

describe('hpa_search_genes with limits that are not lowered', () => {
  const bench = useSearch({ env: { HPA_CLAMP_LIMITS: 'false' } });

  it('refuses a limit over the cap, and takes the cap and the default', async () => {
    const ids = otherGenes(2);
    bench.atlas.on(SEARCH_URL, finding({}, copiesOf('SLC30A8', ids)));
    const refused = await bench.fail({ genes: ids, limit: 1001 });
    expect(refused).toMatchObject({
      code: JsonRpcErrorCode.ValidationError,
      reason: 'limit_too_large',
      message: 'limit was 1,001, and this tool returns at most 1,000 per call.',
      recovery:
        'Repeat the call with limit at or below the cap named in this error, then continue with offset.',
    });
    expect(bench.atlas.requests).toEqual([]);
    for (const limit of [1000, 25, undefined]) {
      const { data } = await bench.call({ genes: ids, limit });
      expect(data.genes).toHaveLength(2);
      expect(data).not.toHaveProperty('notice');
    }
  });
});

describe('hpa_search_genes on a release newer than its multiplex names', () => {
  const bench = useSearch({ saved: true });

  it('says that a stained cell type without a match may have another name now', async () => {
    const search = 'multiplex_tissue:Pancreas;Pancreas;Beta cells';
    bench.atlas.on(SEARCH_URL, finding({ [search]: [] }));
    const answer = await bench.call({
      stained_cell_type: { tissue: 'pancreas', cell_type: 'beta cells' },
    });
    expect(answer.data.notice).toBe(
      'No gene matches stained_cell_type "Beta cells" in "Pancreas" at all. Drop it. Multiplex names are from release 26.0 and HPA now serves 27.0, so this one may have changed.',
    );
    expectSameSurfaces(answer);
  });
});

describe('hpa_search_genes with bundled dependent advanced_query options on a newer release', () => {
  const bench = useSearch();

  it('rewrites ce_enriched skipped cell type to Any and warns on zero hits or misses on a newer release', async () => {
    const rewritten = 'ce_enriched:Liver;Any;Very high';
    bench.atlas.on(SEARCH_URL, finding({ [rewritten]: [ALB] }));
    const hit = await bench.call({ advanced_query: 'ce_enriched:Liver;Very high' });
    expect(symbolsOf(hit)).toEqual(['ALB']);
    expect(hit.data.applied_filters).toBe(`advanced_query "${rewritten}"`);
    expect(hit.data.notice).toBeUndefined();
    expectSameSurfaces(hit);

    bench.publish(SAVED_RELEASE);
    const zeroSearch = 'protein_class:Enzymes;Oxidoreductases';
    bench.atlas.on(SEARCH_URL, finding({ [zeroSearch]: [] }));
    const zero = answered(
      await finishOnNewRelease(
        bench.atlas,
        SAVED_RELEASE.version,
        bench.start({ advanced_query: zeroSearch }),
      ),
    ) as Answer;
    expect(zero.data.total).toBe(0);
    expect(zero.data.notice).toContain(
      'Dependent search values are from release 26.0 and HPA now serves 27.0, so this one may have changed.',
    );
    expectSameSurfaces(zero);

    const miss = await bench.fail({ advanced_query: 'protein_class:Enzymes;NotASubclass' });
    expect(miss.reason).toBe('bad_query');
    expect(miss.message).toContain(
      'Dependent search values are from release 26.0 and HPA now serves 27.0, so this one may have changed.',
    );
  });
});

describe('hpa_search_genes comma-aware gene lists (#12) and candidate UniProt (#17)', () => {
  const bench = useSearch();
  const MUC16 = 'ENSG00000181143';
  const EGFR = 'ENSG00000146648';
  const KRAS = 'ENSG00000133703';

  it('resolves array comma lists, lone comma descriptions, mixed delimiters, and rejects >1,000 post-split names', async () => {
    const rows = copiesOf('ALB', [EGFR, KRAS, MUC16]);
    bench.atlas.on(SEARCH_URL, finding({}, rows));

    const fromArray = await bench.call({ genes: ['EGFR, KRAS'] });
    expect(symbolsOf(fromArray)).toEqual(['EGFR', 'KRAS']);
    expectSameSurfaces(fromArray);

    const loneDesc = await bench.call({ genes: 'Mucin 16, cell surface associated' as never });
    expect(symbolsOf(loneDesc)).toEqual(['MUC16']);
    expectSameSurfaces(loneDesc);

    const mixed = await bench.call({ genes: ['Mucin 16, cell surface associated; EGFR'] });
    expect(symbolsOf(mixed)).toEqual(['EGFR', 'MUC16']);
    expectSameSurfaces(mixed);

    bench.atlas.requests.length = 0;
    const ids = [...BUNDLED_SNAPSHOT.genes.keys()].slice(0, 1002);
    const pairs = Array.from({ length: 501 }, (_, i) => `${ids[i * 2]}, ${ids[i * 2 + 1]}`);
    const failure = await bench.fail({ genes: pairs });
    expect(failure.code).toBe(JsonRpcErrorCode.InvalidParams);
    expect(bench.atlas.requests).toEqual([]);
  });

  it('exposes candidate uniprot, omits empty UniProt columns, and partitions indistinguishable notices', async () => {
    const matr3 = await bench.call({ genes: ['MATR3'] });
    expect(matr3.data.candidates).toEqual([
      {
        input: 'MATR3',
        matched_by: 'symbol',
        matches: [
          {
            symbol: 'MATR3',
            ensembl_id: 'ENSG00000015479',
            uniprot: ['P43243'],
            description: 'Matrin 3',
          },
          {
            symbol: 'MATR3',
            ensembl_id: 'ENSG00000280987',
            uniprot: [],
            description: 'Matrin 3',
          },
        ],
      },
    ]);
    expect(matr3.text).toContain('| UniProt |');
    expect(matr3.data.notice).toContain(
      '"MATR3" names 2 genes; pass one of the Ensembl IDs in candidates.',
    );
    expectSameSurfaces(matr3);

    const polr = await bench.call({ genes: ['POLR2J3'] });
    expect(polr.text).not.toContain('| UniProt |');
    expect(polr.data.notice).toContain(
      '"POLR2J3" names 2 records that HPA does not tell apart; pass both Ensembl IDs in candidates in one call.',
    );
    expectSameSurfaces(polr);

    const mixed = await bench.call({ genes: ['p21', 'TBCE'] });
    expect(mixed.data.notice).toContain(
      '"p21" names 3 genes; pass one of the Ensembl IDs in candidates.',
    );
    expect(mixed.data.notice).toContain(
      '"TBCE" names 2 records that HPA does not tell apart; pass both Ensembl IDs in candidates in one call.',
    );
    expectSameSurfaces(mixed);
  });
});
