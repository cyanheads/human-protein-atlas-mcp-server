/**
 * @fileoverview Tests for `hpa_get_expression`: what each source says of a gene, how a
 * focus name ranks, pages, and what is left of an answer when a source can't be read.
 * @module tests/tools/get-expression.test
 */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { describe, expect, it } from 'vitest';
import { ATLAS_ROWS, ATLAS_TABLE, atlasRow, copiesOf } from '../helpers/atlas-rows.js';
import { BUNDLED_SNAPSHOT } from '../helpers/bundled-snapshot.js';
import { settle, until } from '../helpers/clock.js';
import {
  fails,
  finds,
  hangs,
  type Reply,
  readSearch,
  SEARCH_URL,
  sends,
} from '../helpers/fake-atlas.js';
import { GENE_IDS, SEARCH_ROWS } from '../helpers/fixtures.js';
import { TEST_SNAPSHOT } from '../helpers/request-scope.js';
import { expectSameSurfaces } from '../helpers/surfaces.js';
import {
  answered,
  finishOnNewRelease,
  HPA_CREDIT,
  RELEASE_LINE,
  type ToolAnswer,
  useTool,
} from '../helpers/tool-bench.js';

const load = async () =>
  (await import('@/mcp-server/tools/definitions/get-expression.tool.js')).getExpressionTool;
type Answer = ToolAnswer<Awaited<ReturnType<typeof load>>>;

const { ALB, CYP3A4, OR4F5, SLC30A8 } = GENE_IDS;
const HPA_FILE_URL = 'https://www.proteinatlas.org/download/tsv/rna_tissue_hpa.tsv.zip';

const GTEX_CREDIT = 'Includes GTEx v8, which is not the most current GTEx release: gtexportal.org.';
const ENRICHED =
  "Enriched means at least four times any other name in this source's class list. Group enriched means that of a few names together against the rest, so one of them can be close to another. Neither means absent elsewhere.";
const OWN_LIST =
  'A class is relative to its own list of names: a gene can be enriched among tissues and unspecific among cell types.';
const FROM_BLOOD =
  'A protein secreted to blood can give a signal far from the cells that make it. Check secretome_location for each gene.';
const ANNOTATORS =
  "HPA's annotators see RNA data when they set the staining profile, so staining does not independently confirm RNA.";

/** What one source says of one gene. */
const reading = ({ data }: Answer, source: string, symbol: string) => {
  const gene = data.sources
    .find((block) => block.source === source)
    ?.genes.find((entry) => entry.symbol === symbol);
  if (!gene) throw new Error(`The answer has no ${symbol} in ${source}.`);
  return gene;
};

/** Specifiers asked for, over all searches. */
const askedColumns = (urls: readonly string[]): string[] =>
  urls.filter((url) => url.startsWith(SEARCH_URL)).flatMap((url) => readSearch(url).columns);

describe("on the package's own names", () => {
  const bench = useTool(load);
  const { atlas } = bench;

  describe('a marker question', () => {
    it('is answered from every live source that has a focus name', async () => {
      atlas.answerSearches(ATLAS_TABLE);
      const answer = await bench.call({
        genes: ['CYP3A4'],
        focus: ['liver', 'hepatocytes'],
        limit: 3,
      });
      const gene = { symbol: 'CYP3A4', ensembl_id: CYP3A4 };
      const insideBlock =
        'Compare names inside this block only. HPA normalizes each source separately, so the same unit in two sources is not the same scale.';
      const oneDonor =
        'From one female donor, so there is no testis or prostate. A missing value means not measured, not zero.';

      expect(answer.data).toEqual({
        sources: [
          {
            source: 'tissue_rna',
            unit: 'nTPM',
            names_total: 51,
            detection_cutoff: 1,
            comparability: `${insideBlock} Each value is the higher of HPA and GTEx. Name tissue_rna_hpa and tissue_rna_gtex to see whether they agree.`,
            genes: [
              {
                ...gene,
                class: 'Tissue enriched',
                distribution: 'Detected in some',
                specificity_score: 4,
                tau: 0.93,
                elevated_in: ['liver'],
                measured_in: 51,
                detected_in: 11,
                values: [
                  { name: 'liver', value: 3367.1 },
                  { name: 'small intestine', value: 754.5 },
                  { name: 'duodenum', value: 713 },
                ],
                focus: [
                  {
                    name: 'liver',
                    measured: true,
                    value: 3367.1,
                    rank: 1,
                    next_name: 'small intestine',
                    next_value: 754.5,
                    fold_over_next: 4.46,
                  },
                ],
              },
            ],
          },
          {
            source: 'cell_type_rna',
            unit: 'nCPM',
            names_total: 155,
            detection_cutoff: 1,
            comparability: insideBlock,
            genes: [
              {
                ...gene,
                class: 'Group enriched',
                distribution: 'Detected in some',
                specificity_score: 64,
                tau: 0.94,
                elevated_in: ['Enterocytes', 'Hepatocytes'],
                measured_in: 155,
                detected_in: 31,
                values: [
                  { name: 'Hepatocytes', value: 4103.5 },
                  { name: 'Enterocytes', value: 2089.9 },
                  { name: 'Paneth cells', value: 47.7 },
                ],
                focus: [
                  {
                    name: 'Hepatocytes',
                    measured: true,
                    value: 4103.5,
                    rank: 1,
                    next_name: 'Enterocytes',
                    next_value: 2089.9,
                    fold_over_next: 1.96,
                  },
                ],
              },
            ],
          },
          {
            source: 'tissue_protein_ms',
            unit: 'intensity',
            names_total: 20,
            comparability: `${insideBlock} ${oneDonor}`,
            genes: [
              {
                ...gene,
                class: 'Tissue enriched',
                distribution: 'Detected in some',
                tau: 0.85,
                elevated_in: ['liver'],
                measured_in: 5,
                values: [
                  { name: 'liver', value: 110494763.1 },
                  { name: 'jejunum', value: 6187703.1 },
                  { name: 'ileum', value: 370355.7 },
                ],
                focus: [
                  {
                    name: 'liver',
                    measured: true,
                    value: 110494763.1,
                    rank: 1,
                    next_name: 'jejunum',
                    next_value: 6187703.1,
                    fold_over_next: 17.86,
                  },
                ],
              },
            ],
          },
          {
            source: 'cell_type_protein_ms',
            unit: 'intensity',
            names_total: 27,
            comparability: `${insideBlock} ${oneDonor}`,
            genes: [
              {
                ...gene,
                class: 'Cell type enriched',
                distribution: 'Detected in single',
                specificity_score: 1973991,
                tau: 1,
                elevated_in: ['Hepatocytes'],
                measured_in: 1,
                values: [{ name: 'Hepatocytes', value: 197399118.3 }],
                // Measured nowhere else, so there is no next name.
                focus: [{ name: 'Hepatocytes', measured: true, value: 197399118.3, rank: 1 }],
              },
            ],
          },
          {
            source: 'tissue_protein_ihc',
            unit: 'staining level',
            names_total: 281,
            comparability:
              'Levels are read by eye and only ordered: not detected, low, medium, high. A missing level means not assessed.',
            genes: [
              {
                ...gene,
                reliability: 'Enhanced',
                measured_in: 107,
                staining: [
                  { tissue: 'colon', cell_type: 'endocrine cells', level: 'high' },
                  { tissue: 'colon', cell_type: 'enterocytes', level: 'high' },
                  { tissue: 'colon', cell_type: 'goblet cells', level: 'high' },
                ],
                focus: [
                  {
                    name: 'liver',
                    measured: true,
                    cell_type: 'hepatocytes',
                    level: 'high',
                    as_strong_elsewhere: 9,
                  },
                  {
                    name: 'liver',
                    measured: true,
                    cell_type: 'cholangiocytes',
                    level: 'not_detected',
                  },
                ],
              },
            ],
          },
        ],
        genes: [
          {
            ...gene,
            uniprot: ['P08684'],
            description: 'Cytochrome P450 family 3 subfamily A member 4',
            inputs: ['CYP3A4'],
            page_url: 'https://v26.proteinatlas.org/ENSG00000160868-CYP3A4',
          },
        ],
        deferred: [],
        next_offset: 3,
        focus_not_in_source: [
          { source: 'tissue_rna', name: 'hepatocytes' },
          { source: 'cell_type_rna', name: 'liver', use_instead: 'Hepatocytes' },
          { source: 'tissue_protein_ms', name: 'hepatocytes' },
          { source: 'cell_type_protein_ms', name: 'liver', use_instead: 'Hepatocytes' },
        ],
        sources_unavailable: [],
        candidates: [],
        not_found: [],
        caveats: [ENRICHED, OWN_LIST, ANNOTATORS],
        release: RELEASE_LINE,
        credit: `${HPA_CREDIT} ${GTEX_CREDIT} Single-cell data: Karlsson M et al., Sci Adv 2021, doi:10.1126/sciadv.abh2169. Built from public datasets including Tabula Sapiens; see its data policy.`,
      });
      expectSameSurfaces(answer);
    });

    it('takes one request while the address has room for all sources', async () => {
      atlas.answerSearches(ATLAS_TABLE);
      await bench.call({ genes: ['CYP3A4'], focus: ['liver', 'hepatocytes'] });
      expect(atlas.requests).toHaveLength(1);
      expect(readSearch(atlas.urls[0] ?? '').genes).toEqual([CYP3A4]);
      const columns = askedColumns(atlas.urls);
      expect(new Set(columns).size).toBe(columns.length);
    });

    it('ranks a name below the highest against that one', async () => {
      atlas.answerSearches(ATLAS_TABLE);
      const answer = await bench.call({
        genes: ['SLC30A8'],
        focus: ['kidney', 'skin', 'liver', 'pancreas'],
        sources: ['tissue_rna'],
        limit: 0,
      });
      const next = { measured: true, next_name: 'pancreas', next_value: 49.4 };
      expect(reading(answer, 'tissue_rna', 'SLC30A8')).toMatchObject({
        values: [],
        focus: [
          { name: 'kidney', value: 3.8, rank: 3, fold_over_next: 0.08, ...next },
          // HPA's column says skin 1.
          { name: 'skin', value: 0.7, rank: 7, fold_over_next: 0.01, ...next },
          // 30 of the 51 tissues have more than nothing.
          { name: 'liver', value: 0, rank: 31, fold_over_next: 0, ...next },
          {
            name: 'pancreas',
            measured: true,
            value: 49.4,
            rank: 1,
            next_name: 'salivary gland',
            next_value: 12.1,
            fold_over_next: 4.08,
          },
        ],
      });
      expect(answer.data.next_offset).toBeUndefined();
      // Kidney is third, and what stands beside it is the first, not the fourth.
      expect(answer.text).toContain(
        '| Gene | Name | Measured | Value | Rank | Highest other name | Highest other value | Fold over it |',
      );
      expectSameSurfaces(answer);
    });
  });

  describe('zero and not measured', () => {
    it('stay apart: a gene without a trace has values, and no rank', async () => {
      atlas.answerSearches(ATLAS_TABLE);
      const answer = await bench.call({
        genes: ['OR4F5'],
        sources: ['tissue_rna', 'cell_type_rna'],
        focus: ['liver', 'hepatocytes', 'microglia'],
        limit: 2,
      });
      expect(reading(answer, 'tissue_rna', 'OR4F5')).toEqual({
        symbol: 'OR4F5',
        ensembl_id: OR4F5,
        class: 'Not detected',
        distribution: 'Not detected',
        measured_in: 51,
        detected_in: 0,
        values: [
          { name: 'adipose tissue', value: 0 },
          { name: 'adrenal gland', value: 0 },
        ],
        focus: [{ name: 'liver', measured: true, value: 0 }],
      });
      const cellTypes = reading(answer, 'cell_type_rna', 'OR4F5');
      expect(cellTypes).toMatchObject({ measured_in: 137, detected_in: 0 });
      expect(cellTypes.focus).toEqual([
        { name: 'Hepatocytes', measured: true, value: 0 },
        { name: 'Microglia', measured: false },
      ]);
      // HPA links no accession, and nothing is enriched.
      expect(answer.data.genes).toEqual([
        {
          symbol: 'OR4F5',
          ensembl_id: OR4F5,
          uniprot: [],
          description: 'Olfactory receptor family 4 subfamily F member 5',
          inputs: ['OR4F5'],
          page_url: 'https://v26.proteinatlas.org/ENSG00000186092-OR4F5',
        },
      ]);
      expect(answer.data.caveats).toEqual([OWN_LIST]);
      expectSameSurfaces(answer);
    });

    it('stay apart in mass spectrometry, which has no detection cutoff', async () => {
      atlas.answerSearches(ATLAS_TABLE);
      const answer = await bench.call({
        genes: ['SLC30A8', 'CEACAM5'],
        sources: ['tissue_protein_ms'],
        focus: ['pancreas', 'stomach'],
        limit: 20,
      });
      expect(reading(answer, 'tissue_protein_ms', 'SLC30A8')).toEqual({
        symbol: 'SLC30A8',
        ensembl_id: SLC30A8,
        class: 'Not detected',
        distribution: 'Not detected',
        measured_in: 0,
        values: [],
        focus: [
          { name: 'pancreas', measured: false },
          { name: 'stomach', measured: false },
        ],
      });
      const measured = reading(answer, 'tissue_protein_ms', 'CEACAM5');
      expect(measured.values).toHaveLength(18);
      expect(measured.values?.map(({ name }) => name)).not.toContain('spleen');
      expect(measured.focus).toEqual([
        { name: 'pancreas', measured: false },
        {
          name: 'stomach',
          measured: true,
          value: 3690596,
          rank: 9,
          next_name: 'colon',
          next_value: 49432922.2,
          fold_over_next: 0.07,
        },
      ]);
      // A class of a group, where the names are tissues.
      expect(measured.elevated_in).toEqual(['intestine', 'skin']);
      expectSameSurfaces(answer);
    });
  });

  describe('a caveat', () => {
    it('about blood stands beside protein of a secreted one', async () => {
      atlas.answerSearches(ATLAS_TABLE);
      const answer = await bench.call({ genes: ['ALB'], sources: ['tissue_protein_ms'], limit: 1 });
      expect(answer.data.genes[0]?.secretome_location).toBe('Secreted to blood');
      expect(answer.data.caveats).toEqual([FROM_BLOOD]);
      expect(answer.data.credit).toBe(HPA_CREDIT);
      expectSameSurfaces(answer);
    });

    it('about blood is left out beside RNA', async () => {
      atlas.answerSearches(ATLAS_TABLE);
      const answer = await bench.call({ genes: ['ALB'], sources: ['immune_cell_rna'], limit: 1 });
      expect(answer.data.genes[0]?.secretome_location).toBe('Secreted to blood');
      expect(answer.data.caveats).toEqual([]);
      expect(answer.data.credit).toBe(
        `${HPA_CREDIT} Immune cells: Uhlen M et al., Science 2019, doi:10.1126/science.aax9198.`,
      );
    });

    it('about a source is left out when it measured none of the genes', async () => {
      atlas.answerSearches(ATLAS_TABLE);
      const secreted = atlasRow('SLC30A8', { 'Secretome location': 'Secreted to blood' });
      atlas.answerSearches({ ...ATLAS_TABLE, rows: [secreted] });
      const answer = await bench.call({ genes: ['SLC30A8'], sources: ['tissue_protein_ms'] });
      expect(answer.data.caveats).toEqual([]);
    });
  });

  describe('sources', () => {
    it('are tissue_rna when none is named and nothing is in focus', async () => {
      atlas.answerSearches(ATLAS_TABLE);
      const { data } = await bench.call({ genes: ['ALB'] });
      expect(data.sources.map(({ source }) => source)).toEqual(['tissue_rna']);
      expect(data.sources[0]?.genes[0]?.values).toHaveLength(10);
      expect(data.sources[0]?.genes[0]).not.toHaveProperty('focus');
      expect(data).toMatchObject({ next_offset: 10, focus_not_in_source: [] });
    });

    it('come back in the order asked, however they are written', async () => {
      atlas.answerSearches(ATLAS_TABLE);
      const { data } = await bench.call({
        genes: ['ALB'],
        sources: ['Immune cell RNA', 'tissue-rna', ' ', 'TISSUE_RNA'] as never,
        limit: 1,
      });
      expect(data.sources.map(({ source }) => source)).toEqual(['immune_cell_rna', 'tissue_rna']);
    });

    it('are the values HPA sends for them, and nothing is asked twice', async () => {
      atlas.answerSearches(ATLAS_TABLE);
      const sources = ['brain_region_rna', 'immune_cell_rna', 'cell_type_protein_ms'] as const;
      const answer = await bench.call({ genes: ['ALB'], sources: [...sources], limit: 2 });
      expect(reading(answer, 'brain_region_rna', 'ALB')).toMatchObject({
        class: 'Low region specificity',
        tau: 0.26,
        measured_in: 11,
        detected_in: 6,
        values: [
          { name: 'basal ganglia', value: 1.5 },
          { name: 'hypothalamus', value: 1.4 },
        ],
      });
      const immune = reading(answer, 'immune_cell_rna', 'ALB');
      expect(immune).toMatchObject({
        measured_in: 19,
        detected_in: 0,
        // Equal values stand in alphabetical order, whatever the letter case.
        values: [
          { name: 'naive CD4 T-cell', value: 0.1 },
          { name: 'basophil', value: 0 },
        ],
      });
      // HPA writes "Not detected" for this score.
      expect(immune).not.toHaveProperty('tau');
      expect(reading(answer, 'cell_type_protein_ms', 'ALB').values?.[0]).toEqual({
        name: 'Glomeruli',
        value: 11372019848.3,
      });
      expect(atlas.requests).toHaveLength(1);
      expectSameSurfaces(answer);
    });
  });

  describe('pages', () => {
    it('continue every list, and end with the longest', async () => {
      atlas.answerSearches(ATLAS_TABLE);
      const input = { genes: ['CYP3A4', 'CEACAM5'], sources: ['tissue_protein_ms' as const] };
      const names = { CYP3A4: [] as string[], CEACAM5: [] as string[] };
      const offsets: (number | undefined)[] = [];
      let offset: number | undefined = 0;
      while (offset !== undefined) {
        const answer: Answer = await bench.call({ ...input, limit: 7, offset });
        for (const symbol of ['CYP3A4', 'CEACAM5'] as const) {
          const { values = [] } = reading(answer, 'tissue_protein_ms', symbol);
          names[symbol].push(...values.map(({ name }) => name));
        }
        expectSameSurfaces(answer);
        expect(answer.data.notice).toBeUndefined();
        offset = answer.data.next_offset;
        offsets.push(offset);
      }
      expect(offsets).toEqual([7, 14, undefined]);
      expect(names.CYP3A4).toEqual(['liver', 'jejunum', 'ileum', 'colon', 'salivary gland']);
      expect(names.CEACAM5).toHaveLength(18);
      expect(new Set(names.CEACAM5).size).toBe(18);
      expect(names.CEACAM5.slice(5, 9)).toEqual(['fallopian tube', 'ileum', 'lung', 'stomach']);
      expect(names.CEACAM5.at(-1)).toBe('cerebral cortex');
    });

    it('end exactly at the last name', async () => {
      atlas.answerSearches(ATLAS_TABLE);
      const input = { genes: ['CEACAM5'], sources: ['tissue_protein_ms' as const] };
      const whole = await bench.call({ ...input, limit: 18 });
      expect(whole.data.next_offset).toBeUndefined();
      const short = await bench.call({ ...input, limit: 17 });
      expect(short.data.next_offset).toBe(17);
    });

    it('past the end are empty and say how long the lists are', async () => {
      atlas.answerSearches(ATLAS_TABLE);
      const answer = await bench.call({
        genes: ['CEACAM5'],
        sources: ['tissue_protein_ms'],
        focus: ['colon'],
        offset: 18,
      });
      const gene = reading(answer, 'tissue_protein_ms', 'CEACAM5');
      expect(gene.values).toEqual([]);
      // The focus is whole on every page.
      expect(gene.focus).toMatchObject([{ name: 'colon', rank: 1 }]);
      expect(answer.data.next_offset).toBeUndefined();
      expect(answer.data.notice).toBe('offset 18 is past the end: the total is 18.');
      expectSameSurfaces(answer);
    });
  });

  describe('limit', () => {
    const one = { genes: ['CYP3A4'], sources: ['tissue_rna' as const] };

    it('returns every name when it is over the length of the list', async () => {
      atlas.answerSearches(ATLAS_TABLE);
      const answer = await bench.call({ ...one, limit: 20_000 });
      expect(reading(answer, 'tissue_rna', 'CYP3A4').values).toHaveLength(51);
      expect(answer.data.next_offset).toBeUndefined();
      expect(answer.data.notice).toBeUndefined();
      expectSameSurfaces(answer);
    });

    it('is lowered to 20,000 values over all lists, and says so', async () => {
      atlas.answerSearches(ATLAS_TABLE);
      const over = await bench.call({ ...one, limit: 20_001 });
      expect(over.data.notice).toBe(
        'limit was 20,001; this tool returns at most 20,000 names for each gene and source per call. If the answer has a next_offset, pass it to continue.',
      );
      // Two genes in three sources are six lists.
      const input = {
        genes: ['CYP3A4', 'ALB'],
        sources: ['tissue_rna', 'immune_cell_rna', 'brain_region_rna'] as const,
      };
      const six = await bench.call({ ...input, sources: [...input.sources], limit: 3334 });
      expect(six.data.notice).toMatch(/^limit was 3,334; this tool returns at most 3,333 names/);
      const at = await bench.call({ ...input, sources: [...input.sources], limit: 3333 });
      expect(at.data.notice).toBeUndefined();
    });

    it('of 0 returns the focus alone', async () => {
      atlas.answerSearches(ATLAS_TABLE);
      const withFocus = await bench.call({ ...one, focus: ['liver'], limit: 0, offset: 100 });
      expect(reading(withFocus, 'tissue_rna', 'CYP3A4')).toMatchObject({
        values: [],
        focus: [{ name: 'liver', rank: 1 }],
      });
      expect(withFocus.data.notice).toBeUndefined();
      expect(withFocus.data.next_offset).toBeUndefined();

      const without = await bench.call({ ...one, limit: 0 });
      expect(without.data.notice).toBe(
        'limit 0 returns only the focus, and there is none in this answer.',
      );
      expectSameSurfaces(without);
    });

    it.each([
      ['"3"', '3', 3],
      ['" 2 "', ' 2 ', 2],
      ['1e1', '1e1', 10],
      ['blank text', ' ', 10],
    ])('is read from %s', async (_, limit, expected) => {
      atlas.answerSearches(ATLAS_TABLE);
      const answer = await bench.call({ ...one, limit: limit as never });
      expect(reading(answer, 'tissue_rna', 'CYP3A4').values).toHaveLength(expected);
    });

    it.each([
      ['limit', -1],
      ['limit', 1.5],
      ['limit', 'ten'],
      ['offset', -1],
      ['offset', 0.5],
    ])('refuses %s %s', async (field, value) => {
      const failure = await bench.fail({ ...one, [field]: value });
      expect(failure.code).toBe(JsonRpcErrorCode.InvalidParams);
      expect(failure.message).toContain(field);
      expect(atlas.requests).toEqual([]);
    });
  });

  describe('genes', () => {
    it('that lead nowhere stand beside the ones that were read', async () => {
      atlas.answerSearches(ATLAS_TABLE);
      const answer = await bench.call({
        genes: ['p21', 'XIST', 'P02768', 'ALB', 'ENSG00000163631.18'],
        limit: 1,
      });
      expect(answer.data.genes).toEqual([
        {
          symbol: 'ALB',
          ensembl_id: ALB,
          uniprot: ['P02768'],
          description: 'Albumin',
          inputs: ['P02768', 'ALB', 'ENSG00000163631.18'],
          also_synonym_of: ['FBF1'],
          secretome_location: 'Secreted to blood',
          page_url: 'https://v26.proteinatlas.org/ENSG00000163631-ALB',
        },
      ]);
      expect(answer.data.sources[0]?.genes).toHaveLength(1);
      expect(answer.data.candidates).toMatchObject([
        {
          input: 'p21',
          matched_by: 'synonym',
          matches: [
            { symbol: 'CDKN1A', ensembl_id: 'ENSG00000124762' },
            { symbol: 'NSG1' },
            { symbol: 'TCEAL1' },
          ],
        },
      ]);
      expect(answer.data.not_found).toMatchObject([{ input: 'XIST' }]);
      expect(answer.data.notice).toBe(
        '"p21" names 3 genes; pass one of the Ensembl IDs in candidates. HPA holds protein-coding genes only and lists none under "XIST". Pass the gene symbol if you know it. To search gene names and descriptions, use hpa_search_genes with query.',
      );
      expectSameSurfaces(answer);
    });

    it('that all lead nowhere are an answer without rows, and take no request', async () => {
      const answer = await bench.call({ genes: ['XIST'], focus: ['liver'] });
      expect(answer.data).toMatchObject({ sources: [], genes: [], caveats: [] });
      expect(answer.data.not_found).toMatchObject([{ input: 'XIST' }]);
      expect(answer.data.next_offset).toBeUndefined();
      expect(answer.data.credit).toBe(HPA_CREDIT);
      expect(atlas.requests).toEqual([]);
      expectSameSurfaces(answer);
    });

    it('HPA no longer returns are among the ones not found', async () => {
      atlas.answerSearches({ ...ATLAS_TABLE, withoutGenes: [ALB] });
      const answer = await bench.call({ genes: ['ALB', 'CYP3A4'], limit: 1 });
      expect(answer.data.genes.map(({ symbol }) => symbol)).toEqual(['CYP3A4']);
      expect(answer.data.sources[0]?.genes.map(({ symbol }) => symbol)).toEqual(['CYP3A4']);
      expect(answer.data.not_found).toEqual([{ input: 'ALB', nearest: [] }]);
      expect(answer.data.notice).toContain('lists none under "ALB"');
      expectSameSurfaces(answer);
    });

    it.each([
      ['commas', 'CYP3A4, ALB'],
      ['line breaks', 'CYP3A4\r\nALB\n'],
      ['semicolons', 'CYP3A4;ALB;'],
      ['a JSON array in text', '["CYP3A4","ALB"]'],
    ])('can be one text with %s', async (_, genes) => {
      atlas.answerSearches(ATLAS_TABLE);
      const { data } = await bench.call({ genes: genes as never, limit: 1 });
      expect(data.genes.map(({ symbol }) => symbol)).toEqual(['CYP3A4', 'ALB']);
    });

    it('are read in any number up to 50, by one request, and defer the 51st', async () => {
      const ids = [...BUNDLED_SNAPSHOT.genes.keys()].slice(0, 50);
      atlas.answerSearches({ ...ATLAS_TABLE, rows: copiesOf('CYP3A4', [...ids, ALB]) });
      const { data } = await bench.call({ genes: ids });
      expect(data.sources[0]?.genes.map(({ ensembl_id }) => ensembl_id)).toEqual(ids);
      expect(data.sources[0]?.genes[49]?.values).toHaveLength(10);
      expect(data.deferred).toEqual([]);
      expect(atlas.requests).toHaveLength(1);

      const over = await bench.call({ genes: [...ids, 'ALB'] });
      expect(over.data.genes.map(({ ensembl_id }) => ensembl_id)).toEqual(ids);
      expect(over.data.deferred).toEqual([ALB]);
    });

    it.each([[[]], [['', '  ']], [' , ']])('are needed: %j is refused', async (genes) => {
      const failure = await bench.fail({ genes });
      expect(failure.code).toBe(JsonRpcErrorCode.InvalidParams);
      expect(atlas.requests).toEqual([]);
    });
  });

  describe('a focus name', () => {
    it.each([
      ['LIVER', 'tissue_rna', 'liver'],
      [' small  intestines ', 'tissue_rna', 'small intestine'],
      ['T cells', 'cell_type_rna', 'T-cells'],
      ['t‑cells', 'cell_type_rna', 'T-cells'],
      ['T–cell', 'cell_type_rna', 'T-cells'],
      ['Muller glia', 'cell_type_rna', 'Müller glia'],
      ['M\u00fcller glia', 'cell_type_rna', 'Müller glia'],
      ['Mu\u0308ller glia', 'cell_type_rna', 'Müller glia'],
    ])('%j is %s\u2019s %s', async (written, source, name) => {
      atlas.answerSearches(ATLAS_TABLE);
      const answer = await bench.call({
        genes: ['CYP3A4'],
        focus: [written],
        sources: [source] as never,
        limit: 0,
      });
      expect(reading(answer, source, 'CYP3A4').focus).toMatchObject([{ name, measured: true }]);
      expect(answer.data.notice).toBeUndefined();
    });

    it('that was read as another says so, and two names for one are one', async () => {
      atlas.answerSearches(ATLAS_TABLE);
      const answer = await bench.call({
        genes: ['CYP3A4'],
        focus: ['heart', 'heart muscle', 'fat', 'skin 1'],
        sources: ['tissue_rna'],
        limit: 0,
      });
      expect(reading(answer, 'tissue_rna', 'CYP3A4').focus?.map(({ name }) => name)).toEqual([
        'heart muscle',
        'adipose tissue',
        'skin',
      ]);
      expect(answer.data.notice).toBe(
        'Read "heart" as heart muscle, "fat" as adipose tissue, and "skin 1" as skin.',
      );
    });

    it('only an unread source has is named with that source', async () => {
      atlas.answerSearches(ATLAS_TABLE);
      const answer = await bench.call({
        genes: ['CYP3A4'],
        focus: ['hepatocytes'],
        sources: ['tissue_rna'],
        limit: 1,
      });
      expect(reading(answer, 'tissue_rna', 'CYP3A4')).not.toHaveProperty('focus');
      expect(answer.data.focus_not_in_source).toEqual([
        { source: 'tissue_rna', name: 'hepatocytes' },
      ]);
      expect(answer.data.notice).toBe(
        '"hepatocytes" is in none of the sources read. To rank it, name cell_type_rna, cell_type_protein_ms, or tissue_protein_ihc in sources.',
      );
      expectSameSurfaces(answer);
    });

    it('a source splits or pools is explained on its row', async () => {
      atlas.answerSearches(ATLAS_TABLE);
      const answer = await bench.call({
        genes: ['CYP3A4'],
        focus: ['CD8+ T cells', 'hepatocytes'],
        sources: ['immune_cell_rna'],
        limit: 1,
      });
      expect(answer.data.focus_not_in_source).toEqual([
        {
          source: 'immune_cell_rna',
          name: 'CD8+ T cells',
          note: 'HPA holds these T cells separately here: naive CD8 T-cell and memory CD8 T-cell.',
        },
        { source: 'immune_cell_rna', name: 'hepatocytes' },
      ]);
      expect(answer.data.notice).toBe(
        '"CD8+ T cells" is in none of the sources read. To rank it, name cell_type_protein_ms in sources. "hepatocytes" is in none of the sources read. To rank it, name cell_type_rna, cell_type_protein_ms, or tissue_protein_ihc in sources.',
      );
      expectSameSurfaces(answer);
    });

    it('no source has is refused with the nearest names, before any request', async () => {
      const failure = await bench.fail({ genes: ['CYP3A4'], focus: ['livr', 'liver', 'xyzzy'] });
      expect(failure).toMatchObject({
        code: JsonRpcErrorCode.ValidationError,
        reason: 'unknown_name',
        data: { field: 'focus', value: 'livr', topic: 'tissues' },
        recovery:
          'Call hpa_list_reference with the topic named in this error, pass one of its values, and repeat the call.',
      });
      expect(failure.data.nearest).toContain('liver');
      expect(failure.message).toContain('liver');
      expect(failure.message).toContain('tissues');
      expect(failure.message).toContain('No source has "xyzzy" either.');
      expect(failure.text).toContain('Call hpa_list_reference with the topic named in this error');
      expect(atlas.requests).toEqual([]);
    });

    it.each([
      [
        'Granulocytes',
        'immune_cells',
        [],
        "HPA gives it classes in immune_lineage_rna, without values. hpa_get_gene shows a gene's class there, and elevated_in of hpa_search_genes finds the genes elevated in it.",
      ],
      [
        'Gallbladder cancer',
        'cell_lines',
        ['SNU-308'],
        'HPA gives it classes in cell_line_rna, without values. To read values, pass its members: SNU-308.',
      ],
      [
        'Leukemia',
        'cell_lines',
        [],
        'HPA gives it classes in cell_line_rna, without values. Use hpa_find_cell_lines with cancer "Leukemia" to read all 93 lines, or pass some of them here: hpa_list_reference with topic cell_lines and filter Leukemia lists them.',
      ],
    ])(
      'that HPA only classes, %s, is refused with what takes it',
      async (name, topic, nearest, note) => {
        const failure = await bench.fail({ genes: ['CYP3A4'], focus: [name] });
        expect(failure).toMatchObject({
          reason: 'unknown_name',
          data: { field: 'focus', value: name, topic, nearest },
        });
        expect(failure.message).toContain(note);
        expect(failure.message).not.toContain('Did you mean');
      },
    );

    it('that is a class group has its highest member, ranked against the names outside it', async () => {
      atlas.answerSearches(ATLAS_TABLE);
      const answer = await bench.call({ genes: ['CYP3A4'], focus: ['gut'], limit: 0 });
      expect(answer.data.sources.map(({ source }) => source)).toEqual([
        'tissue_rna',
        'tissue_protein_ms',
      ]);
      // The duodenum has 713.0, and stands inside the group.
      expect(reading(answer, 'tissue_rna', 'CYP3A4').focus).toEqual([
        {
          name: 'Intestine',
          measured: true,
          value: 754.5,
          highest_member: 'small intestine',
          rank: 2,
          next_name: 'liver',
          next_value: 3367.1,
          fold_over_next: 0.22,
        },
      ]);
      expect(reading(answer, 'tissue_protein_ms', 'CYP3A4').focus).toMatchObject([
        { name: 'Intestine', value: 6187703.1, highest_member: 'jejunum', next_name: 'liver' },
      ]);
      expect(answer.data.focus_not_in_source).toEqual([]);
      expect(answer.data.notice).toContain('Read "gut" as Intestine.');
      expect(answer.data.notice).toContain(
        'tissue_rna has no value for Intestine itself. It is given the highest of its 4 members (colon, duodenum, rectum, small intestine), and ranked against the names outside it.',
      );
      expectSameSurfaces(answer);
    });

    it.each([
      [
        'endothelial cells',
        'cell_type_rna was not read for "endothelial cells". HPA holds these cells by kind here: Vascular endothelial cells and Lymphatic endothelial cells. Pass those names in focus to rank them.',
      ],
      [
        'small intestine',
        'tissue_protein_ms was not read for "small intestine". Of the small intestine, HPA holds duodenum, jejunum, and ileum here. Pass those names in focus to rank them.',
      ],
    ])('that a source splits is named with that source: %s', async (name, sentence) => {
      atlas.answerSearches(ATLAS_TABLE);
      const answer = await bench.call({ genes: ['CYP3A4'], focus: [name], limit: 0 });
      expect(answer.data.notice).toContain(sentence);
      // A caller who chose the sources isn't told about the others.
      const chosen = await bench.call({
        genes: ['CYP3A4'],
        focus: [name],
        sources: ['tissue_protein_ihc'],
        limit: 0,
      });
      expect(chosen.data.notice ?? '').not.toContain('was not read');
    });

    it.each(['aorta', 'Artery', 'coronary arteries'])(
      'for %s is refused with the name that holds it',
      async (name) => {
        const failure = await bench.fail({ genes: ['CYP3A4'], focus: [name] });
        expect(failure).toMatchObject({ reason: 'unknown_name', data: { topic: 'tissues' } });
        expect(failure.data.nearest).toEqual(['blood vessel']);
        expect(failure.message).toContain('blood vessel is the nearest');
      },
    );

    it('for beta cells is refused with where they can be asked for', async () => {
      const failure = await bench.fail({ genes: ['SLC30A8'], focus: ['beta cells'] });
      expect(failure.reason).toBe('unknown_name');
      expect(failure.message).toContain(
        'Pancreatic islet cells is the nearest and pools alpha, beta, and delta cells.',
      );
      expect(failure.message).toContain(
        'For beta cells alone, call hpa_search_genes with stained_cell_type { tissue: "Pancreas", cell_type: "Beta cells" }.',
      );
    });

    it('is one of at most 20, and blank ones are none', async () => {
      atlas.answerSearches(ATLAS_TABLE);
      const tissues = BUNDLED_SNAPSHOT.names.values.tissue_rna.entries.map(({ value }) => value);
      const most = { genes: ['CYP3A4'], sources: ['tissue_rna' as const], limit: 0 };
      const twenty = await bench.call({ ...most, focus: tissues.slice(0, 20) });
      expect(reading(twenty, 'tissue_rna', 'CYP3A4').focus).toHaveLength(20);
      const refused = await bench.fail({ ...most, focus: tissues.slice(0, 21) });
      expect(refused.code).toBe(JsonRpcErrorCode.InvalidParams);

      const blank = await bench.call({ genes: ['CYP3A4'], focus: [' ', ''], limit: 1 });
      expect(blank.data.sources.map(({ source }) => source)).toEqual(['tissue_rna']);
      expect(blank.data.focus_not_in_source).toEqual([]);
    });
  });

  describe('the separate datasets', () => {
    const all = ['tissue_rna_hpa', 'tissue_rna_gtex', 'tissue_rna_fantom'] as const;

    it('are read from their files, and say what they lack', async () => {
      await bench.readFiles('rna_tissue_hpa', 'rna_tissue_gtex', 'rna_tissue_fantom');
      const answer = await bench.call({
        genes: ['SLC30A8', 'OR4F5'],
        sources: [...all],
        focus: ['pancreas', 'colon'],
        limit: 2,
      });
      const pancreas = { name: 'pancreas', measured: true, rank: 1 };
      expect(answer.data.sources.map(({ names_total }) => names_total)).toEqual([5, 3, 3]);
      expect(reading(answer, 'tissue_rna_hpa', 'SLC30A8')).toEqual({
        symbol: 'SLC30A8',
        ensembl_id: SLC30A8,
        measured_in: 5,
        detected_in: 3,
        values: [
          { name: 'pancreas', value: 49.4 },
          { name: 'kidney', value: 3.8 },
        ],
        focus: [
          { ...pancreas, value: 49.4, next_name: 'kidney', next_value: 3.8, fold_over_next: 13 },
          { name: 'colon', measured: false },
        ],
      });
      expect(reading(answer, 'tissue_rna_gtex', 'SLC30A8').focus).toEqual([
        { ...pancreas, value: 12.3, next_name: 'retina', next_value: 0.2, fold_over_next: 61.5 },
      ]);
      expect(reading(answer, 'tissue_rna_fantom', 'SLC30A8').values).toEqual([
        { name: 'pancreas', value: 31.5 },
        { name: 'retina', value: 4.1 },
      ]);
      expect(reading(answer, 'tissue_rna_gtex', 'OR4F5')).toEqual({
        symbol: 'OR4F5',
        ensembl_id: OR4F5,
        measured_in: 0,
        detected_in: 0,
        values: [],
        focus: [{ name: 'pancreas', measured: false }],
      });
      // GTEx has one value for all of the intestine.
      expect(answer.data.focus_not_in_source).toEqual([
        { source: 'tissue_rna_gtex', name: 'colon', use_instead: 'intestine' },
      ]);
      expect(answer.data.notice).toBe(
        'tissue_rna_hpa covers only some of its tissues for OR4F5: see measured_in. tissue_rna_gtex does not hold OR4F5. tissue_rna_fantom does not hold OR4F5.',
      );
      expect(answer.data.credit).toBe(
        `${HPA_CREDIT} ${GTEX_CREDIT} Includes FANTOM5 data, CC BY 4.0.`,
      );
      expect(answer.data.caveats).toEqual([]);
      expect(answer.data.genes[0]).not.toHaveProperty('secretome_location');
      expect(atlas.requests).toEqual([]);
      expectSameSurfaces(answer);
    });

    it('count the genes past the fifth that they lack', async () => {
      await bench.readFiles('rna_tissue_gtex');
      const { data } = await bench.call({
        genes: ['ALB', 'CEACAM5', 'CYP3A4', 'EGFR', 'OR4F5', 'TP53', 'INS'],
        sources: ['tissue_rna_gtex'],
      });
      expect(data.notice).toBe(
        'tissue_rna_gtex does not hold ALB, CEACAM5, CYP3A4, EGFR, OR4F5, and 2 more.',
      );
    });

    it('are read beside a live source, without waiting for each other', async () => {
      await bench.readFiles('rna_tissue_hpa');
      atlas.answerSearches(ATLAS_TABLE);
      const answer = await bench.call({
        genes: ['SLC30A8'],
        sources: ['tissue_rna_hpa', 'tissue_rna'],
        limit: 1,
      });
      expect(answer.data.sources.map(({ source }) => source)).toEqual([
        'tissue_rna_hpa',
        'tissue_rna',
      ]);
      expect(answer.data.sources_unavailable).toEqual([]);
      expectSameSurfaces(answer);
    });
  });

  describe('a source that fails', () => {
    /** With 50 genes, the columns of these take two requests, the staining in the second. */
    const inTwoRequests = {
      genes: [...BUNDLED_SNAPSHOT.genes.keys()].slice(0, 50),
      sources: [
        'tissue_rna' as const,
        'cell_type_rna' as const,
        'tissue_protein_ms' as const,
        'cell_type_protein_ms' as const,
        'tissue_protein_ihc' as const,
      ],
      limit: 1,
    };
    /** Answers the request for staining differently from the other one. */
    const exceptForStaining =
      (reply: Reply): Reply =>
      (request) =>
        readSearch(request.url).columns.some((column) => column.startsWith('ct_APE_'))
          ? reply(request)
          : finds({ ...ATLAS_TABLE, rows: copiesOf('CYP3A4', inTwoRequests.genes) })(request);

    it('costs only itself, and the notice says how to ask for it again', async () => {
      await bench.readFiles('rna_tissue_hpa');
      atlas.on(SEARCH_URL, fails(503));
      const answer = await bench.call({
        genes: ['SLC30A8'],
        sources: ['tissue_rna', 'tissue_rna_hpa', 'immune_cell_rna'],
        limit: 1,
      });
      expect(answer.data.sources.map(({ source }) => source)).toEqual(['tissue_rna_hpa']);
      expect(answer.data.sources_unavailable).toEqual([
        { source: 'tissue_rna', reason: 'upstream_unavailable' },
        { source: 'immune_cell_rna', reason: 'upstream_unavailable' },
      ]);
      // Its genes are known without it.
      expect(answer.data.genes).toHaveLength(1);
      expect(answer.data.not_found).toEqual([]);
      expect(answer.data.notice).toBe(
        'This answer lacks tissue_rna and immune_cell_rna, which could not be read. Ask for them again in a minute by name in sources.',
      );
      expect(answer.data.credit).toBe(HPA_CREDIT);
      expect(atlas.requests).toHaveLength(3);
      expectSameSurfaces(answer);
    });

    it('after 429 is given the seconds to wait', async () => {
      await bench.readFiles('rna_tissue_hpa');
      atlas.on(SEARCH_URL, fails(429, { 'retry-after': '20' }));
      const answer = await bench.call({
        genes: ['SLC30A8'],
        sources: ['tissue_rna', 'tissue_rna_hpa'],
        limit: 1,
      });
      const [missing] = answer.data.sources_unavailable;
      expect(missing).toMatchObject({ source: 'tissue_rna', reason: 'upstream_busy' });
      expect(missing?.retry_after).toBeGreaterThanOrEqual(20);
      expect(answer.data.notice).toBe(
        `This answer lacks tissue_rna, which could not be read. Ask for it again in ${missing?.retry_after} seconds by name in sources.`,
      );
      expectSameSurfaces(answer);
    });

    it('for good is not one to ask for again', async () => {
      await bench.readFiles('rna_tissue_hpa');
      atlas.on(SEARCH_URL, fails(400));
      const answer = await bench.call({
        genes: ['SLC30A8'],
        sources: ['tissue_rna', 'tissue_rna_hpa'],
        limit: 1,
      });
      expect(answer.data.sources_unavailable).toEqual([
        { source: 'tissue_rna', reason: 'upstream_changed' },
      ]);
      expect(answer.data.notice).toBe(
        'This answer lacks tissue_rna, which could not be read. Asking again gives the same: HPA no longer sends it in the expected form.',
      );
    });

    it('costs the ones in its request, not those in the next', async () => {
      atlas.on(SEARCH_URL, exceptForStaining(fails(503)));
      const answer = await bench.call(inTwoRequests);
      expect(answer.data.sources.map(({ source }) => source)).toEqual([
        'tissue_rna',
        'cell_type_rna',
        'tissue_protein_ms',
        'cell_type_protein_ms',
      ]);
      expect(answer.data.sources_unavailable).toEqual([
        { source: 'tissue_protein_ihc', reason: 'upstream_unavailable' },
      ]);
      expect(answer.data.genes).toHaveLength(50);
      // The caveat about staining beside RNA has nothing to stand on.
      expect(answer.data.caveats).not.toContain(ANNOTATORS);
      expectSameSurfaces(answer);
    });

    it('to answer in the time of the call leaves what was read before', async () => {
      atlas.on(SEARCH_URL, exceptForStaining(hangs));
      const answer = await bench.call(inTwoRequests);
      expect(answer.data.sources).toHaveLength(4);
      expect(answer.data.sources_unavailable).toEqual([
        { source: 'tissue_protein_ihc', reason: 'deadline_exceeded' },
      ]);
    });

    it('still downloading when the time ends is one to ask for in 10 seconds', async () => {
      atlas.answerSearches(ATLAS_TABLE).on(HPA_FILE_URL, hangs);
      const answer = await bench.call({
        genes: ['SLC30A8'],
        sources: ['tissue_rna', 'tissue_rna_hpa'],
        limit: 1,
      });
      expect(answer.data.sources.map(({ source }) => source)).toEqual(['tissue_rna']);
      expect(answer.data.sources_unavailable).toEqual([
        { source: 'tissue_rna_hpa', reason: 'data_loading', retry_after: 10 },
      ]);
      expect(answer.data.notice).toBe(
        'This answer lacks tissue_rna_hpa, which could not be read. Ask for it again in 10 seconds by name in sources.',
      );
      expectSameSurfaces(answer);
    });

    it('is thrown when nothing else is left', async () => {
      atlas.on(SEARCH_URL, fails(503));
      const failure = await bench.fail({ genes: ['CYP3A4'], sources: ['tissue_rna'] });
      expect(failure).toMatchObject({
        code: JsonRpcErrorCode.ServiceUnavailable,
        reason: 'upstream_unavailable',
        data: { retryable: true },
        recovery:
          'Wait a minute and repeat this same call. If it fails again, tell the user that the Human Protein Atlas is not answering.',
      });
      expect(atlas.requests).toHaveLength(3);
    });
  });

  describe('a failure of the whole call', () => {
    const input = { genes: ['CYP3A4'], sources: ['tissue_rna' as const] };

    it.each([
      [
        'a web page instead of data',
        sends('<html>maintenance</html>', { headers: { 'content-type': 'text/html' } }),
        JsonRpcErrorCode.ServiceUnavailable,
        'upstream_unavailable',
        'Wait a minute and repeat this same call. If it fails again, tell the user that the Human Protein Atlas is not answering.',
      ],
      [
        'too many requests',
        fails(429, { 'retry-after': '30' }),
        JsonRpcErrorCode.RateLimited,
        'upstream_busy',
        'Wait the seconds in retryAfter, then repeat this same call, with fewer genes or sources if it happens again.',
      ],
      [
        'no answer',
        hangs,
        JsonRpcErrorCode.Timeout,
        'deadline_exceeded',
        'Repeat this same call. Parts already read are kept, so it continues from there; ask for fewer genes or sources if it happens again.',
      ],
      [
        'a refused search',
        fails(400),
        JsonRpcErrorCode.SerializationError,
        'upstream_changed',
        'Tell the user to check for a newer version of this server. hpa_list_reference with topic data_status shows the release in use.',
      ],
    ])('from %s has its reason and what to do next', async (_, reply, code, reason, recovery) => {
      atlas.on(SEARCH_URL, reply);
      const failure = await bench.fail(input);
      expect(failure).toMatchObject({ code, reason, recovery });
      expect(failure.text).toContain(recovery);
      if (reason === 'upstream_busy') expect(failure.data.retryAfter).toBeGreaterThanOrEqual(30);
    });

    it('from columns that are all gone says that the source has changed', async () => {
      const withoutHeaders = [...ATLAS_TABLE.columns].flatMap(([id, headers]) =>
        id === 'eg' ? [] : headers,
      );
      atlas.answerSearches({ ...ATLAS_TABLE, withoutHeaders });
      expect(await bench.fail(input)).toMatchObject({ reason: 'upstream_changed' });
    });

    it('from a file that is still downloading gives the seconds to wait', async () => {
      atlas.on(HPA_FILE_URL, hangs);
      const call = bench.start({ genes: ['SLC30A8'], sources: ['tissue_rna_hpa'] });
      await until(() => atlas.urls.includes(HPA_FILE_URL));
      expect(await settle(call)).toMatchObject({
        code: JsonRpcErrorCode.ServiceUnavailable,
        reason: 'data_loading',
        message: 'The data file rna_tissue_hpa is still loading. Repeat the call in 10 seconds.',
        data: { retryAfter: 10, retryable: true },
        recovery:
          'Wait the seconds in retryAfter, then repeat this same call. hpa_list_reference with topic data_status shows progress.',
      });
    });

    it('from a file that HPA refuses names the file and the seconds to wait', async () => {
      atlas.on(HPA_FILE_URL, fails(404));
      const call = bench.start({ genes: ['SLC30A8'], sources: ['tissue_rna_hpa'] });
      await until(() => atlas.urls.includes(HPA_FILE_URL));
      const failure = await settle(call);
      expect(failure).toMatchObject({
        code: JsonRpcErrorCode.ServiceUnavailable,
        reason: 'data_load_failed',
        recovery:
          'Repeat the call after the seconds in retryAfter. hpa_list_reference with topic data_status names the file and the cause.',
      });
      expect(failure).toHaveProperty('data.retryAfter');
      expect(failure).toHaveProperty(
        'message',
        expect.stringContaining('The data file rna_tissue_hpa could not be loaded.'),
      );
    });

    it('is the cancellation when the caller leaves, whatever was read', async () => {
      await bench.readFiles('rna_tissue_hpa');
      atlas.on(SEARCH_URL, hangs);
      const caller = new AbortController();
      const call = bench.start(
        { genes: ['SLC30A8'], sources: ['tissue_rna', 'tissue_rna_hpa'] },
        { signal: caller.signal },
      );
      await until(() => atlas.requests.length > 0);
      caller.abort(new Error('The user pressed stop.'));
      const failure = await settle(call);
      expect(failure).toMatchObject({
        code: JsonRpcErrorCode.RequestCancelled,
        message: 'The user pressed stop.',
      });
      expect(atlas.requests[0]?.signal.aborted).toBe(true);
    });
  });

  it('is read again when HPA moves to another release during the call', async () => {
    atlas.on(
      SEARCH_URL,
      finds({ ...ATLAS_TABLE, rows: [atlasRow('SLC30A8')] }),
      finds({
        columns: TEST_SNAPSHOT.columns,
        rows: [atlasRow('SLC30A8', { 'Tissue RNA - pancreas [nTPM]': '51.0' })],
      }),
    );
    bench.publish({ version: '27.0', date: '2027-05-05' });
    const answer = answered(
      await finishOnNewRelease(
        atlas,
        '27.0',
        bench.start({ genes: ['SLC30A8', 'XIST'], limit: 1 }),
      ),
    ) as Answer;

    expect(reading(answer, 'tissue_rna', 'SLC30A8').values).toEqual([
      { name: 'pancreas', value: 51 },
    ]);
    expect(answer.data.release).toBe('27.0, 2027-05-05');
    expect(answer.data.credit).toMatch(/^Human Protein Atlas \(v27\.proteinatlas\.org\)/);
    expect(answer.data.genes[0]?.page_url).toBe(
      'https://v27.proteinatlas.org/ENSG00000164756-SLC30A8',
    );
    const { notice = '' } = answer.data;
    expect(notice).toContain(
      'The Human Protein Atlas moved to release 27.0 during this call, so everything here was read again from it.',
    );
    expect(notice.split('lists none under "XIST"')).toHaveLength(2);
    expect(answer.text.split('**Notice:**')).toHaveLength(2);
    expect(answer.text.split('**Credit:**')).toHaveLength(2);
    expectSameSurfaces(answer);
  });
});

describe('with HPA_CLAMP_LIMITS=false', () => {
  const bench = useTool(load, { env: { HPA_CLAMP_LIMITS: 'false' } });
  const input = { genes: ['CYP3A4', 'ALB'], sources: ['tissue_rna' as const] };

  it('a limit over the cap is refused, with the cap in the message', async () => {
    const failure = await bench.fail({ ...input, limit: 10_001 });
    expect(failure).toMatchObject({
      code: JsonRpcErrorCode.ValidationError,
      reason: 'limit_too_large',
      message:
        'limit was 10,001, and this tool returns at most 10,000 names for each gene and source per call.',
      data: { requested: 10_001, cap: 10_000 },
      recovery:
        'Repeat the call with limit at or below the cap named in this error, then continue with offset.',
    });
    expect(bench.atlas.requests).toEqual([]);
  });

  it('a limit at the cap is taken', async () => {
    bench.atlas.answerSearches(ATLAS_TABLE);
    const { data } = await bench.call({ ...input, limit: 10_000 });
    expect(data.sources[0]?.genes[1]?.values).toHaveLength(51);
    expect(data.notice).toBeUndefined();
  });

  it('refuses > 50 resolved genes as too_many_genes before any upstream request', async () => {
    const ids = [...BUNDLED_SNAPSHOT.genes.keys()].slice(0, 51);
    const failure = await bench.fail({ genes: ids, sources: ['tissue_rna'] });
    expect(failure).toMatchObject({
      code: JsonRpcErrorCode.ValidationError,
      reason: 'too_many_genes',
      message: '51 genes were given, and this tool reads at most 50 per call.',
      data: { requested: 51, cap: 50 },
    });
    expect(String(failure.recovery)).toContain('50');
    expect(bench.atlas.requests).toEqual([]);
  });

  it('accepts > 50 raw inputs that resolve to <= 50 distinct genes', async () => {
    const pool = [...BUNDLED_SNAPSHOT.genes.keys()].filter((id) => id !== ALB && id !== CYP3A4);
    const ids = [ALB, CYP3A4, ...pool.slice(0, 48)];
    bench.atlas.answerSearches({ ...ATLAS_TABLE, rows: copiesOf('CYP3A4', ids) });
    const raw = [
      'ALB',
      'P02768',
      'alb',
      'ENSG00000163631.18',
      'CYP3A4',
      'P08684',
      ...pool.slice(0, 48),
    ];
    expect(raw).toHaveLength(54);
    const answer = await bench.call({ genes: raw, sources: ['tissue_rna'], limit: 1 });
    expect(answer.data.genes).toHaveLength(50);
    expect(answer.data.deferred).toEqual([]);
  });
});

describe('over-cap gene lists', () => {
  const bench = useTool(load);
  const pool = [...BUNDLED_SNAPSHOT.genes.keys()].filter((id) => id !== ALB && id !== CYP3A4);

  it('reads 50 genes, defers 10, computes the 20,000-value limit cap on 50 genes (400), and keeps unresolved inputs', async () => {
    const ids = pool.slice(0, 60);
    bench.atlas.answerSearches({ ...ATLAS_TABLE, rows: copiesOf('CYP3A4', ids) });

    const answer = await bench.call({
      genes: ['p21', 'XIST', ...ids],
      sources: ['tissue_rna'],
      limit: 1000,
    });
    expect(answer.data.genes.map(({ ensembl_id }) => ensembl_id)).toEqual(ids.slice(0, 50));
    expect(answer.data.sources[0]?.genes.map(({ ensembl_id }) => ensembl_id)).toEqual(
      ids.slice(0, 50),
    );
    expect(answer.data.deferred).toEqual(ids.slice(50));
    expect(answer.data.candidates).toMatchObject([{ input: 'p21' }]);
    expect(answer.data.not_found).toMatchObject([{ input: 'XIST' }]);
    expect(answer.data.notice).toContain('at most 400 names for each gene and source per call.');
    expect(answer.data.notice).toContain('at most 50 genes per call');
    expect(answer.text).toContain('**Deferred:**');
    expectSameSurfaces(answer);

    const rest = await bench.call({
      genes: answer.data.deferred,
      sources: ['tissue_rna'],
      limit: 1,
    });
    expect(rest.data.genes.map(({ ensembl_id }) => ensembl_id)).toEqual(ids.slice(50));
    expect(rest.data.deferred).toEqual([]);
    expectSameSurfaces(rest);
  });

  it('counts aliases once before applying the 50-gene cap and rejects > 1,000 raw inputs', async () => {
    const ids = [ALB, CYP3A4, ...pool.slice(0, 48)];
    bench.atlas.answerSearches({ ...ATLAS_TABLE, rows: copiesOf('CYP3A4', ids) });
    const raw = [
      'ALB',
      'P02768',
      'alb',
      'ENSG00000163631.18',
      'CYP3A4',
      'P08684',
      ...pool.slice(0, 48),
    ];
    const answer = await bench.call({ genes: raw, sources: ['tissue_rna'], limit: 1 });
    expect(answer.data.genes).toHaveLength(50);
    expect(answer.data.deferred).toEqual([]);

    const before = bench.atlas.requests.length;
    const tooManyRaw = [...BUNDLED_SNAPSHOT.genes.keys()].slice(0, 1001);
    const failure = await bench.fail({ genes: tooManyRaw, sources: ['tissue_rna'] });
    expect(failure.code).toBe(JsonRpcErrorCode.InvalidParams);
    expect(bench.atlas.requests).toHaveLength(before);

    const splitIds = [...BUNDLED_SNAPSHOT.genes.keys()].slice(0, 1002);
    const pairs = Array.from(
      { length: 501 },
      (_, i) => `${splitIds[i * 2]}, ${splitIds[i * 2 + 1]}`,
    );
    const splitFailure = await bench.fail({ genes: pairs, sources: ['tissue_rna'] });
    expect(splitFailure.code).toBe(JsonRpcErrorCode.InvalidParams);
    expect(bench.atlas.requests).toHaveLength(before);
  });

  it('splits array comma lists, preserves lone comma descriptions, defers past 50 after splitting, and exposes candidate uniprot', async () => {
    const MUC16 = 'ENSG00000181143';
    const ids = pool.slice(0, 52);
    bench.atlas.answerSearches({
      ...ATLAS_TABLE,
      rows: copiesOf('CYP3A4', [...ids, MUC16, ALB]),
    });

    const commaArray = await bench.call({
      genes: ['Mucin 16, cell surface associated; ALB'],
      sources: ['tissue_rna'],
      limit: 1,
    });
    expect(commaArray.data.genes.map(({ symbol }) => symbol)).toEqual(['MUC16', 'ALB']);
    expectSameSurfaces(commaArray);

    const paired = Array.from({ length: 26 }, (_, i) => `${ids[i * 2]}, ${ids[i * 2 + 1]}`);
    const capped = await bench.call({ genes: paired, sources: ['tissue_rna'], limit: 1 });
    expect(capped.data.genes).toHaveLength(50);
    expect(capped.data.deferred).toEqual(ids.slice(50));
    expectSameSurfaces(capped);

    const ambig = await bench.call({ genes: ['MATR3', 'TBCE'], sources: ['tissue_rna'] });
    expect(ambig.data.candidates[0]?.matches[0]?.uniprot).toEqual(['P43243']);
    expect(ambig.data.candidates[0]?.matches[1]?.uniprot).toEqual([]);
    expect(ambig.data.notice).toContain(
      '"MATR3" names 2 genes; pass one of the Ensembl IDs in candidates.',
    );
    expect(ambig.data.notice).toContain(
      '"TBCE" names 2 records that HPA does not tell apart; pass both Ensembl IDs in candidates in one call.',
    );
    expectSameSurfaces(ambig);
  });
});

describe('on names of a saved, later release', () => {
  const bench = useTool(load, { saved: true });
  const { atlas } = bench;
  const table = { rows: [...SEARCH_ROWS, ...ATLAS_ROWS], columns: TEST_SNAPSHOT.columns };

  it('cell lines have the cancer they are from', async () => {
    atlas.answerSearches(table);
    const answer = await bench.call({
      genes: ['CEACAM5'],
      sources: ['cell_line_rna'],
      focus: ['hepg2', 'PLC/PRF/5'],
      limit: 2,
    });
    expect(answer.data.sources[0]?.names_total).toBe(35);
    expect(reading(answer, 'cell_line_rna', 'CEACAM5')).toMatchObject({
      class: 'Cancer enhanced',
      elevated_in: ['Gallbladder cancer'],
      measured_in: 35,
      detected_in: 3,
      values: [
        { name: 'PLC/PRF/5', value: 6.9, group: 'Liver cancer' },
        { name: 'JHH-5', value: 6.3, group: 'Liver cancer' },
      ],
      focus: [
        { name: 'Hep-G2', measured: true, next_name: 'PLC/PRF/5', next_value: 6.9 },
        { name: 'PLC/PRF/5', rank: 1, next_name: 'JHH-5', fold_over_next: 1.1 },
      ],
    });
    expect(answer.data.release).toBe('27.0, 2027-05-05');
    expect(answer.data.credit).toContain('Cell lines: Jin H et al., Nat Commun 2023');
    expectSameSurfaces(answer);
  });

  it('names with signs in them are asked for and found', async () => {
    atlas.answerSearches(table);
    const focus = [
      'LAMP5+ glycinergic inhibitory',
      'macrophages & monocytes',
      'Midbrain-hindbrain inhibitory neurons',
    ];
    const answer = await bench.call({
      genes: ['SLC30A8'],
      sources: ['brain_cell_type_rna'],
      focus,
      limit: 1,
    });
    expect(reading(answer, 'brain_cell_type_rna', 'SLC30A8').focus).toMatchObject([
      { name: 'LAMP5+ glycinergic inhibitory', value: 15, rank: 1, fold_over_next: 1.85 },
      { name: 'Macrophages & Monocytes', value: 1.3 },
      { name: 'Midbrain–hindbrain inhibitory neurons', value: 4.4 },
    ]);
    expectSameSurfaces(answer);
  });

  describe('staining', () => {
    it('stands strongest first, with what is not a level at the end', async () => {
      atlas.answerSearches(table);
      const answer = await bench.call({
        genes: ['CEACAM5'],
        sources: ['tissue_protein_ihc'],
        limit: 100,
      });
      const gene = reading(answer, 'tissue_protein_ihc', 'CEACAM5');
      expect(answer.data.sources[0]?.names_total).toBe(92);
      expect(gene).toMatchObject({ measured_in: 31, reliability: 'Enhanced' });
      expect(gene.staining).toHaveLength(31);
      expect(gene.staining?.slice(0, 11)).toEqual([
        { tissue: 'colon', cell_type: 'endocrine cells', level: 'high' },
        { tissue: 'colon', cell_type: 'enterocytes', level: 'high' },
        { tissue: 'colon', cell_type: 'enterocytes', structure: 'Microvilli', level: 'high' },
        { tissue: 'colon', cell_type: 'goblet cells', level: 'high' },
        { tissue: 'colon', cell_type: 'mucosal lymphoid cells', level: 'medium' },
        { tissue: 'stomach', cell_type: 'glandular cells', sample: 1, level: 'medium' },
        { tissue: 'stomach', cell_type: 'glandular cells', sample: 2, level: 'medium' },
        { tissue: 'liver', cell_type: 'hepatocytes', level: 'low' },
        { tissue: 'skin', cell_type: 'epidermal cells', sample: 2, level: 'low' },
        { tissue: 'tonsil', cell_type: 'squamous epithelial cells', level: 'low' },
        expect.objectContaining({ level: 'not_detected' }),
      ]);
      expect(gene.staining?.at(-1)).toEqual({
        tissue: 'colon',
        cell_type: 'enterocytes',
        structure: 'Gradient',
        note: 'ascending',
      });
      expect(gene).not.toHaveProperty('detected_in');
      expect(answer.data.next_offset).toBeUndefined();
      expectSameSurfaces(answer);
    });

    it('of a tissue is every cell type assessed there, in both samples', async () => {
      atlas.answerSearches(table);
      const answer = await bench.call({
        genes: ['CEACAM5'],
        sources: ['tissue_protein_ihc'],
        focus: ['skin', 'stomach', 'retina'],
        limit: 0,
      });
      const gene = reading(answer, 'tissue_protein_ihc', 'CEACAM5');
      expect(gene.staining).toEqual([]);
      expect(gene.focus).toHaveLength(8);
      expect(gene.focus).toEqual(
        expect.arrayContaining([
          {
            name: 'skin',
            measured: true,
            cell_type: 'epidermal cells',
            sample: 2,
            level: 'low',
            // Of the ten entries with staining, all but this one are elsewhere.
            as_strong_elsewhere: 9,
          },
          {
            name: 'skin',
            measured: true,
            cell_type: 'keratinocytes',
            sample: 1,
            level: 'not_detected',
          },
          {
            name: 'stomach',
            measured: true,
            cell_type: 'glandular cells',
            sample: 1,
            level: 'medium',
            // The five of the colon, and not the second sample of the stomach.
            as_strong_elsewhere: 5,
          },
        ]),
      );
      expect(gene.focus?.at(-1)).toEqual({ name: 'retina', measured: false });
      expectSameSurfaces(answer);
    });

    it('of a cell type is every tissue it was assessed in, and no entry is shown twice', async () => {
      atlas.answerSearches(table);
      const answer = await bench.call({
        genes: ['CEACAM5'],
        sources: ['tissue_protein_ihc'],
        focus: ['glandular cells', 'stomach', 'colon'],
        limit: 0,
      });
      const { focus = [] } = reading(answer, 'tissue_protein_ihc', 'CEACAM5');
      const shown = focus.map(({ cell_type, name, sample, structure }) =>
        [name, cell_type, structure, sample].join(),
      );
      expect(new Set(shown).size).toBe(shown.length);
      expect(new Set(focus.map(({ name }) => name))).toContain('fallopian tube');
      expect(focus.filter(({ name }) => name === 'stomach')).toHaveLength(2);
    });

    it('pages like values do', async () => {
      atlas.answerSearches(table);
      const input = { genes: ['CEACAM5', 'SLC30A8'], sources: ['tissue_protein_ihc' as const] };
      const page = await bench.call({ ...input, limit: 10, offset: 25 });
      expect(reading(page, 'tissue_protein_ihc', 'CEACAM5').staining).toHaveLength(6);
      expect(reading(page, 'tissue_protein_ihc', 'SLC30A8').staining).toEqual([]);
      expect(page.data.next_offset).toBeUndefined();
      const before = await bench.call({ ...input, limit: 5, offset: 20 });
      expect(reading(before, 'tissue_protein_ihc', 'SLC30A8').staining).toHaveLength(5);
      expect(before.data.next_offset).toBe(25);
    });
  });
});
