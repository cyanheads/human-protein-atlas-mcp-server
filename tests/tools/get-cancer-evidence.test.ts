/**
 * @fileoverview Tests for `hpa_get_cancer_evidence`: the four kinds of evidence, what
 * is said where there is none, and what is left of an answer when a kind can't be read.
 * @module tests/tools/get-cancer-evidence.test
 */

import { join } from 'node:path';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { beforeEach, describe, expect, it } from 'vitest';
import { buildIndexFile } from '@/services/index/index-file.js';
import { copiesOf } from '../helpers/atlas-rows.js';
import { BUNDLED_SNAPSHOT } from '../helpers/bundled-snapshot.js';
import {
  CANCER_TABLE,
  CPTAC_TSV,
  cancerRow,
  prognostic,
  STAINING_TSV,
  survivalHeader,
  tumorRecordXml,
} from '../helpers/cancer-rows.js';
import { settle, until } from '../helpers/clock.js';
import { downloadOf } from '../helpers/data-files.js';
import { fails, finds, hangs, readSearch, SEARCH_URL, sends } from '../helpers/fake-atlas.js';
import { GENE_IDS } from '../helpers/fixtures.js';
import { GENE_TABLE_URL } from '../helpers/release-pages.js';
import { TEST_SNAPSHOT } from '../helpers/request-scope.js';
import { expectSameSurfaces, type ToolSurfaces } from '../helpers/surfaces.js';
import {
  advanceUntil,
  answered,
  HPA_CREDIT,
  RELEASE_LINE,
  type ToolAnswer,
  useTool,
} from '../helpers/tool-bench.js';

const load = async () =>
  (await import('@/mcp-server/tools/definitions/get-cancer-evidence.tool.js'))
    .getCancerEvidenceTool;
type Answer = ToolAnswer<Awaited<ReturnType<typeof load>>>;

const { ALB, CEACAM5, OR4F5 } = GENE_IDS;
const recordUrl = (ensemblId: string) => `https://www.proteinatlas.org/${ensemblId}.xml`;
const CPTAC_URL = 'https://www.proteinatlas.org/download/tsv/cancer_cptac.tsv.zip';
const STAINING_URL = 'https://www.proteinatlas.org/download/tsv/cancer_data.tsv.zip';

const TCGA_CREDIT =
  'Cancer RNA and survival: Uhlen M et al., Science 2017, doi:10.1126/science.aan2507. Based on TCGA data.';
const CPTAC_CREDIT = 'Tumor against normal tissue: CPTAC, CC BY 4.0.';

const LEFT_OUT =
  "The cancer page of a gene at HPA also compares tumors with adjacent tissue in ProteinTalks DB data, whose terms don't let this server pass it on.";

const METHODS = {
  survival:
    'HPA splits patients at the RNA level that gives the lowest log-rank p between the 20th and 80th percentiles and calls p below 0.001 prognostic, which overstates significance. Validated means the same direction in TCGA and an independent cohort, which exists for 10 of 21 cancers. An association is not a cause or a treatment guide.',
  tumor_vs_normal: `CPTAC mass spectrometry, tumor against normal tissue. HPA publishes the fold change and adjusted p, not the sample counts. Not comparable with plasma fold changes. ${LEFT_OUT}`,
  staining:
    "Patients per staining level, up to 12 per cancer, read by eye. Small numbers: report counts, not percentages. HPA publishes one antibody's counts for a gene, and its other antibodies can give very different ones, so name the antibody. To see these tumors, pass it as antibody to hpa_get_images, which can default to another.",
  rna: 'Specificity among 21 cancers in TCGA. HPA publishes values only for the cancers where the gene is elevated.',
};

const CHANGED =
  'Tell the user to check for a newer version of this server. hpa_list_reference with topic data_status shows the release in use.';

const bench = useTool(load);
const { atlas } = bench;

const loadFiles = () => bench.readFiles(['cancer_cptac', CPTAC_TSV], ['cancer_data', STAINING_TSV]);

const sendsRecord = (gene: Parameters<typeof tumorRecordXml>[0]) =>
  sends(tumorRecordXml(gene), { headers: { 'content-type': 'application/xml' } });

const answerRecords = () =>
  atlas.on(recordUrl(CEACAM5), sendsRecord('CEACAM5')).on(recordUrl(ALB), sendsRecord('ALB'));

const only = ({ data }: Answer) => {
  const [gene, ...others] = data.genes;
  if (!gene || others.length > 0) throw new Error('The answer does not hold one gene.');
  return gene;
};

/** The text says on each row what the result says once for an antibody. */
const stainingRows = ({
  antibody_id,
  other_antibodies = [],
  reliability,
  results,
}: NonNullable<Answer['data']['genes'][number]['staining']>) =>
  [{ antibody_id, reliability, results }, ...other_antibodies].flatMap(
    ({ results: rows, ...antibody }) => rows.map((row) => ({ ...antibody, ...row })),
  );

/** The text groups untested cohorts, and lists genes where the result has `assessed`. */
const asShown = ({ data, text }: Answer): ToolSurfaces => ({
  text,
  data: {
    ...data,
    genes: data.genes.map(({ staining, survival, ...gene }) => ({
      ...gene,
      ...(staining && { staining: { ...stainingRows(staining), assessed: gene.symbol } }),
      ...(survival && {
        survival: {
          results: survival.results,
          not_tested: Array.from(
            Map.groupBy(survival.not_tested, ({ cohort }) => cohort),
            ([cohort, untested]) => [cohort, untested.map(({ cancer }) => cancer)],
          ),
        },
      }),
    })),
  },
});

// ── The evidence ────────────────────────────────────────────────────────

describe('with both files loaded', () => {
  beforeEach(async () => {
    await loadFiles();
    answerRecords();
  });

  const pancreatic = (high: number, medium: number, low: number, not_detected: number) => ({
    cancer: 'pancreatic cancer',
    high,
    medium,
    low,
    not_detected,
    patients: high + medium + low + not_detected,
  });

  it('one cancer is read from each dataset under its own label', async () => {
    atlas.answerSearches(CANCER_TABLE);
    const answer = await bench.call({ genes: ['CEACAM5'], cancer: 'pancreatic cancer' });
    expect(answer.data).toEqual({
      genes: [
        {
          symbol: 'CEACAM5',
          ensembl_id: CEACAM5,
          uniprot: ['P06731'],
          description: 'CEA cell adhesion molecule 5',
          inputs: ['CEACAM5'],
          page_url: 'https://v26.proteinatlas.org/ENSG00000105388-CEACAM5/cancer',
          survival: {
            results: [
              {
                cancer: 'Pancreatic Adenocarcinoma',
                cohort: 'tcga',
                verdict: 'unprognostic',
                log_rank_p: 0.0267,
                log_rank_p_text: '2.67e-2',
              },
              {
                cancer: 'Pancreatic Adenocarcinoma',
                cohort: 'validation',
                verdict: 'unprognostic',
                log_rank_p: 0.0137,
                log_rank_p_text: '1.37e-2',
              },
            ],
            not_tested: [],
          },
          tumor_vs_normal: {
            results: [
              {
                cancer: 'Pancreatic ductal adenocarcinoma',
                log2_fold_change: 1.21883,
                adjusted_p: 1.34083776287961e-11,
                adjusted_p_text: '0.0000000000134083776287961',
              },
            ],
            not_measured: [],
          },
          staining: {
            assessed: true,
            antibody_id: 'CAB000021',
            reliability: 'enhanced',
            results: [pancreatic(4, 3, 3, 1)],
            other_antibodies: [
              {
                antibody_id: 'CAB000022',
                reliability: 'enhanced',
                results: [pancreatic(7, 1, 2, 0)],
              },
              {
                antibody_id: 'HPA011041',
                reliability: 'supported',
                results: [pancreatic(0, 0, 8, 4)],
              },
              {
                antibody_id: 'HPA019758',
                reliability: 'enhanced',
                results: [pancreatic(4, 1, 2, 3)],
              },
            ],
          },
          rna: {
            class: 'Cancer enhanced',
            distribution: 'Detected in many',
            // HPA sends colon first.
            elevated: [
              { cancer: 'Rectum Adenocarcinoma', value: 2245.2, unit: 'pTPM' },
              { cancer: 'Colon Adenocarcinoma', value: 1966.2, unit: 'pTPM' },
            ],
          },
        },
      ],
      deferred: [],
      methods: METHODS,
      not_covered: [],
      evidence_unavailable: [],
      candidates: [],
      not_found: [],
      release: RELEASE_LINE,
      credit: `${HPA_CREDIT} ${TCGA_CREDIT} ${CPTAC_CREDIT}`,
    });
    // One search, for the two cohorts and the four columns of the class, and the gene's record.
    expect(atlas.urls.slice(1)).toEqual([recordUrl(CEACAM5)]);
    expect(readSearch(atlas.urls[0] ?? '')).toMatchObject({ genes: [CEACAM5] });
    expect(readSearch(atlas.urls[0] ?? '').columns).toHaveLength(7);
    expect(answer.text).toContain('**Assessed:** CEACAM5');
    expectSameSurfaces(asShown(answer));
  });

  it('every cancer is read when none is named, blank included', async () => {
    atlas.answerSearches(CANCER_TABLE);
    const answer = await bench.call({ genes: ['CEACAM5', 'OR4F5'], cancer: ' ' });
    const [known, unknown] = answer.data.genes;
    expect(known?.survival?.results).toHaveLength(23);
    expect(known?.survival?.not_tested).toEqual([
      { cancer: 'Glioblastoma Multiforme', cohort: 'tcga' },
      { cancer: 'Glioblastoma Multiforme', cohort: 'validation' },
      { cancer: 'Ovary Serous Cystadenocarcinoma', cohort: 'tcga' },
      { cancer: 'Kidney Chromophobe', cohort: 'tcga' },
      { cancer: 'Kidney Renal Clear Cell Carcinoma', cohort: 'tcga' },
      { cancer: 'Kidney Renal Clear Cell Carcinoma', cohort: 'validation' },
      { cancer: 'Kidney Renal Papillary Cell Carcinoma', cohort: 'tcga' },
      { cancer: 'Thyroid Carcinoma', cohort: 'tcga' },
    ]);
    expect(known?.tumor_vs_normal?.results).toHaveLength(7);
    expect(known?.tumor_vs_normal?.not_measured).toEqual([
      'Glioblastoma multiforme',
      'Liver hepatocellular carcinoma',
      'Ovary Serous Cystadenocarcinoma',
      'Renal cell carcinoma',
    ]);
    // Twelve patients without staining are a result of zero.
    expect(known?.staining?.results).toHaveLength(20);
    expect(known?.staining?.results.find(({ cancer }) => cancer === 'lymphoma')).toEqual({
      cancer: 'lymphoma',
      high: 0,
      medium: 0,
      low: 0,
      not_detected: 12,
      patients: 12,
    });

    // HPA has nothing on this gene, and no zero may say otherwise.
    expect(unknown).toEqual({
      symbol: 'OR4F5',
      ensembl_id: OR4F5,
      uniprot: [],
      description: 'Olfactory receptor family 4 subfamily F member 5',
      inputs: ['OR4F5'],
      page_url: 'https://v26.proteinatlas.org/ENSG00000186092-OR4F5/cancer',
      survival: { results: [], not_tested: expect.objectContaining({ length: 31 }) },
      tumor_vs_normal: { results: [], not_measured: expect.objectContaining({ length: 11 }) },
      staining: { assessed: false, results: [] },
      rna: { class: 'Not detected', distribution: 'Not detected', elevated: [] },
    });
    expect(answer.data.notice).toBeUndefined();
    expect(answer.text).toContain('**Assessed:** CEACAM5 · **Not assessed:** OR4F5');
    expect(answer.text).toContain(
      '| CEACAM5 | CAB000021 | enhanced | lymphoma | 0 | 0 | 0 | 12 | 12 |',
    );
    // A gene without tumors has no antibody to look for.
    expect(atlas.urls).not.toContain(recordUrl(OR4F5));
    expectSameSurfaces(asShown(answer));
  });

  it('a prognostic result has its direction and strength, and a p of zero', async () => {
    const zero = survivalHeader('Kidney Renal Clear Cell Carcinoma (validation)');
    atlas.answerSearches({
      ...CANCER_TABLE,
      rows: [cancerRow('ALB', { [zero]: prognostic('favorable', 'validated', '0.00e+0') })],
    });
    const answer = await bench.call({
      genes: ['ALB'],
      cancer: 'KIRC',
      evidence: ['survival'],
    });
    expect(only(answer).survival).toEqual({
      results: [
        {
          cancer: 'Kidney Renal Clear Cell Carcinoma',
          cohort: 'tcga',
          verdict: 'prognostic',
          direction: 'favorable',
          strength: 'validated',
          log_rank_p: 0.00038,
          log_rank_p_text: '3.80e-4',
        },
        {
          cancer: 'Kidney Renal Clear Cell Carcinoma',
          cohort: 'validation',
          verdict: 'prognostic',
          direction: 'favorable',
          strength: 'validated',
          log_rank_p: 0,
          log_rank_p_text: '0.00e+0',
        },
      ],
      not_tested: [],
    });
    // What wasn't asked for has no place in the answer.
    expect(Object.keys(answer.data.methods)).toEqual(['survival']);
    expect(only(answer)).not.toHaveProperty('staining');
    expect(answer.data.credit).toBe(`${HPA_CREDIT} ${TCGA_CREDIT}`);
    expectSameSurfaces(asShown(answer));
  });

  it('two genes of one symbol have their IDs in the text', async () => {
    const ids = ['ENSG00000015479', 'ENSG00000280987'];
    atlas.answerSearches({ ...CANCER_TABLE, rows: copiesOf('CEACAM5', ids) });
    const { data, text } = await bench.call({ genes: ids, cancer: 'pancreatic cancer' });
    expect(data.genes.map(({ symbol }) => symbol)).toEqual(['MATR3', 'MATR3']);
    expect(text).toContain('**Not assessed:** MATR3 (ENSG00000015479); MATR3 (ENSG00000280987)');
  });

  // ── The antibody behind the staining ──────────────────────────────────

  describe('the staining names its antibody', () => {
    const readStaining = (...genes: string[]) =>
      bench.call({ genes, cancer: 'pancreatic cancer', evidence: ['staining'] });

    it('the one whose counts HPA published, wherever the record lists it', async () => {
      const answer = await readStaining('ALB');
      expect(only(answer).staining).toEqual({
        assessed: true,
        antibody_id: 'HPA031024',
        reliability: 'enhanced',
        results: [pancreatic(0, 7, 1, 2)],
        other_antibodies: [
          {
            antibody_id: 'CAB006262',
            reliability: 'supported',
            results: [pancreatic(0, 3, 4, 4)],
          },
          { antibody_id: 'HPA031025', reliability: 'enhanced', results: [pancreatic(0, 8, 2, 0)] },
        ],
      });
      expect(answer.text).toContain(
        '| ALB | CAB006262 | supported | pancreatic cancer | 0 | 3 | 4 | 4 | 11 |',
      );
      expectSameSurfaces(asShown(answer));
    });

    it.each([
      [
        'HPA does not answer',
        fails(503),
        'The antibody behind the tumor staining of ALB could not be read. Other antibodies of a gene can give very different counts. Repeat the call in a minute to get it.',
      ],
      [
        'the record has another form',
        sends('<other/></proteinAtlas>', { headers: { 'content-type': 'application/xml' } }),
        'The antibody behind the tumor staining of ALB could not be read. Other antibodies of a gene can give very different counts.',
      ],
    ])('or says that it is missing, and keeps the counts, when %s', async (_, reply, notice) => {
      atlas.on(recordUrl(ALB), reply);
      const answer = await readStaining('ALB', 'CEACAM5');
      const [alb, ceacam5] = answer.data.genes;
      expect(alb?.staining).toEqual({ assessed: true, results: [pancreatic(0, 7, 1, 2)] });
      expect(ceacam5?.staining?.antibody_id).toBe('CAB000021');
      expect(answer.data.notice).toBe(notice);
      expect(answer.data.evidence_unavailable).toEqual([]);
      expectSameSurfaces(asShown(answer));
    });
  });

  // ── Evidence HPA doesn't have ─────────────────────────────────────────

  it('a cancer the datasets lack is not covered, and the notice says which one has it', async () => {
    const answer = await bench.call({ genes: ['CEACAM5'], cancer: 'lymphoma' });
    expect(only(answer).staining?.results).toMatchObject([{ cancer: 'lymphoma', patients: 12 }]);
    for (const evidence of ['survival', 'tumor_vs_normal', 'rna']) {
      expect(only(answer)).not.toHaveProperty(evidence);
    }
    expect(answer.data).toMatchObject({
      methods: { staining: METHODS.staining },
      not_covered: [
        { cancer: 'lymphoma', evidence: 'survival' },
        { cancer: 'lymphoma', evidence: 'tumor_vs_normal' },
        { cancer: 'lymphoma', evidence: 'rna' },
      ],
      evidence_unavailable: [],
      credit: HPA_CREDIT,
      notice: `survival, tumor_vs_normal, and rna do not cover lymphoma, which staining covers. ${LEFT_OUT}`,
    });
    expect(atlas.urls).toEqual([recordUrl(CEACAM5)]);
    expectSameSurfaces(asShown(answer));
  });

  it('a cancer that none of the evidence asked for covers has what to ask for', async () => {
    const answer = await bench.call({
      genes: ['CEACAM5'],
      cancer: 'carcinoid',
      evidence: ['survival', 'rna'],
    });
    expect(answer.data.methods).toEqual({});
    expect(answer.data.notice).toBe(
      'survival and rna do not cover carcinoid, which staining covers. Repeat the call with evidence staining.',
    );
    expectSameSurfaces(asShown(answer));
  });

  it("a dataset's own label gives the name the rest is filed under", async () => {
    atlas.answerSearches(CANCER_TABLE);
    const answer = await bench.call({ genes: ['ALB'], cancer: 'Kidney Chromophobe' });
    expect(only(answer).survival).toEqual({
      results: [],
      not_tested: [{ cancer: 'Kidney Chromophobe', cohort: 'tcga' }],
    });
    expect(answer.data.notice).toBe(
      `tumor_vs_normal and staining do not cover Kidney Chromophobe, which survival and rna cover. ${LEFT_OUT} HPA files tumor_vs_normal and staining under renal cancer: pass that as cancer to read them.`,
    );
    expectSameSurfaces(asShown(answer));
  });

  it('a rectal tumor is not sent to protein data on colon tumors', async () => {
    atlas.answerSearches(CANCER_TABLE);
    const { data } = await bench.call({ genes: ['CEACAM5'], cancer: 'rectal cancer' });
    expect(data.notice).toBe(
      `tumor_vs_normal and staining do not cover Rectum Adenocarcinoma, which survival and rna cover. ${LEFT_OUT} HPA files staining under colorectal cancer: pass that as cancer to read it.`,
    );
  });

  // ── A kind that fails ─────────────────────────────────────────────────

  describe('a kind of evidence that fails costs only itself', () => {
    const input = { genes: ['CEACAM5'], cancer: 'pancreatic cancer' };
    const TCGA = survivalHeader('Pancreatic Adenocarcinoma (TCGA)');
    const VALIDATION = survivalHeader('Pancreatic Adenocarcinoma (validation)');
    const RNA = [
      'RNA cancer specificity',
      'RNA cancer distribution',
      'RNA cancer specificity score',
      'RNA cancer specific pTPM',
    ];

    it.each([
      // As HPA writes it in its table for download.
      ['text', 'unprognostic (2.67e-2)'],
      ['a p that is no number', { ...prognostic('favorable', 'potential', 'NA') }],
      ['no direction', { prognostic: 'x', is_prognostic: true as never, p_val: '1e-5' }],
      [
        'another direction',
        { ...prognostic('favorable', 'potential', '1e-5'), 'prognostic type': 'mixed' },
      ],
    ])('survival, for a cell in an unknown form: %s', async (_, cell) => {
      atlas.answerSearches({ ...CANCER_TABLE, rows: [cancerRow('CEACAM5', { [TCGA]: cell })] });
      const answer = await bench.call(input);
      expect(only(answer)).not.toHaveProperty('survival');
      expect(only(answer).rna?.class).toBe('Cancer enhanced');
      expect(only(answer).staining?.assessed).toBe(true);
      expect(answer.data.methods).not.toHaveProperty('survival');
      expect(answer.data.evidence_unavailable).toEqual([
        { evidence: 'survival', reason: 'upstream_changed' },
      ]);
      expect(answer.data.notice).toBe(
        'This answer lacks survival, which could not be read. Asking again gives the same: HPA no longer sends it in the expected form.',
      );
      expect(answer.text).not.toContain('Not tested for survival');
      expectSameSurfaces(asShown(answer));
    });

    it('one survival column, which is named and not called untested', async () => {
      atlas.answerSearches({ ...CANCER_TABLE, withoutHeaders: [VALIDATION] });
      const answer = await bench.call(input);
      expect(only(answer).survival).toMatchObject({
        results: [{ cohort: 'tcga' }],
        not_tested: [],
      });
      expect(answer.data.notice).toBe(
        `The Human Protein Atlas no longer sends "${VALIDATION}", so this answer lacks it.`,
      );
      expectSameSurfaces(asShown(answer));
    });

    it.each([
      ['survival', [TCGA, VALIDATION], 'rna'],
      ['rna', RNA, 'survival'],
    ] as const)('%s, when all its columns are gone', async (evidence, withoutHeaders, other) => {
      atlas.answerSearches({ ...CANCER_TABLE, withoutHeaders });
      const answer = await bench.call(input);
      expect(only(answer)).not.toHaveProperty(evidence);
      expect(only(answer)).toHaveProperty(other);
      expect(answer.data.evidence_unavailable).toEqual([{ evidence, reason: 'upstream_changed' }]);
      expect(answer.data.notice).toContain(`"${withoutHeaders[0]}"`);
      expect(answer.data.notice).toContain(
        `This answer lacks ${evidence}, which could not be read. Asking again gives the same`,
      );
      expectSameSurfaces(asShown(answer));
    });

    it('survival and RNA together, when their search has no answer in time', async () => {
      atlas.on(SEARCH_URL, hangs);
      const answer = await bench.call(input);
      expect(only(answer)).toHaveProperty('tumor_vs_normal');
      expect(only(answer)).toHaveProperty('staining');
      expect(answer.data).toMatchObject({
        evidence_unavailable: [
          { evidence: 'survival', reason: 'deadline_exceeded' },
          { evidence: 'rna', reason: 'deadline_exceeded' },
        ],
        credit: `${HPA_CREDIT} ${CPTAC_CREDIT}`,
        notice:
          'This answer lacks survival and rna, which could not be read. Ask for them again in a minute by name in evidence.',
      });
      expectSameSurfaces(asShown(answer));
    });
  });

  // ── Input ─────────────────────────────────────────────────────────────

  describe('the input', () => {
    it('takes 20 genes in one request and defers the 21st', async () => {
      const genes = [...BUNDLED_SNAPSHOT.genes.keys()].slice(0, 21);
      atlas.answerSearches({ ...CANCER_TABLE, rows: copiesOf('CEACAM5', genes) });
      const { data } = await bench.call({
        genes: genes.slice(0, 20),
        cancer: 'pancreatic cancer',
      });
      expect(data.genes.map(({ ensembl_id }) => ensembl_id)).toEqual(genes.slice(0, 20));
      expect(data.deferred).toEqual([]);
      expect(atlas.requests).toHaveLength(1);
      const over = await bench.call({ genes, cancer: 'pancreatic cancer' });
      expect(over.data.genes.map(({ ensembl_id }) => ensembl_id)).toEqual(genes.slice(0, 20));
      expect(over.data.deferred).toEqual(genes.slice(20));
      expect((await bench.fail({ genes: [' '] })).code).toBe(JsonRpcErrorCode.InvalidParams);
    });

    it('reads a pasted list, and names in any spelling', async () => {
      atlas.answerSearches(CANCER_TABLE);
      const answer = await bench.call({
        genes: '“ceacam5”,\r\nP06731\n alb' as never,
        cancer: ' Pancreatic–Cancer ',
        evidence: 'Tumor vs normal, RNA' as never,
      });
      expect(answer.data.genes.map(({ symbol, inputs }) => [symbol, inputs?.length])).toEqual([
        ['CEACAM5', 2],
        ['ALB', 1],
      ]);
      expect(Object.keys(answer.data.methods)).toEqual(['tumor_vs_normal', 'rna']);
      expect(answer.data.genes[1]?.tumor_vs_normal?.results).toMatchObject([
        { cancer: 'Pancreatic ductal adenocarcinoma', log2_fold_change: 0.333519 },
      ]);
    });

    it('refuses a kind of evidence that does not exist', async () => {
      const failure = await bench.fail({ genes: ['ALB'], evidence: ['mutations'] });
      expect(failure.code).toBe(JsonRpcErrorCode.InvalidParams);
      expect(failure.text).toContain('tumor_vs_normal');
    });

    it('without a gene HPA holds is an answer with no rows', async () => {
      const answer = await bench.call({ genes: ['XIST', 'p21'] });
      expect(answer.data).toMatchObject({
        genes: [],
        methods: {},
        evidence_unavailable: [],
        candidates: [{ input: 'p21' }],
        not_found: [{ input: 'XIST' }],
        credit: HPA_CREDIT,
      });
      expect(answer.data.notice).toContain('lists none under "XIST"');
      expect(atlas.requests).toEqual([]);
      expectSameSurfaces(asShown(answer));
    });

    it('with a gene HPA no longer returns has it among the ones not found', async () => {
      atlas.answerSearches({ ...CANCER_TABLE, withoutGenes: [CEACAM5] });
      const answer = await bench.call({ genes: ['CEACAM5', 'ALB'], cancer: 'pancreatic cancer' });
      expect(answer.data.genes.map(({ symbol }) => symbol)).toEqual(['ALB']);
      expect(answer.data.not_found).toMatchObject([{ input: 'CEACAM5' }]);
      expectSameSurfaces(asShown(answer));
    });
  });
});

// ── The whole call ──────────────────────────────────────────────────────

describe('a failure of the whole call', () => {
  const live = { genes: ['CEACAM5'], evidence: ['survival', 'rna'] };

  it('for a cancer in no dataset names the topic that lists them', async () => {
    const failure = await bench.fail({ genes: ['CEACAM5'], cancer: 'esophageal cancer' });
    expect(failure).toMatchObject({
      code: JsonRpcErrorCode.ValidationError,
      reason: 'unknown_name',
      message: expect.stringMatching(
        /^"esophageal cancer" is not one of the 20 cancers HPA holds, nor a dataset's own label for one\..* under topic cancers\.$/,
      ),
      data: { field: 'cancer', value: 'esophageal cancer', topic: 'cancers' },
      recovery:
        'Call hpa_list_reference with the topic named in this error, pass one of its values, and repeat the call.',
    });
    expect(atlas.requests).toEqual([]);
  });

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
      'Wait the seconds in retryAfter, then repeat this same call, with fewer genes if it happens again.',
    ],
    [
      'no answer',
      hangs,
      JsonRpcErrorCode.Timeout,
      'deadline_exceeded',
      'Repeat this same call. Parts already read are kept, so it continues from there; ask for fewer genes if it happens again.',
    ],
    [
      'a refused search',
      fails(400),
      JsonRpcErrorCode.SerializationError,
      'upstream_changed',
      CHANGED,
    ],
  ])('from %s has its reason and what to do next', async (_, reply, code, reason, recovery) => {
    atlas.on(SEARCH_URL, reply);
    const failure = await bench.fail(live);
    expect(failure).toMatchObject({ code, reason, recovery });
    expect(failure.text).toContain(recovery);
    if (reason === 'upstream_busy') expect(failure.data.retryAfter).toBeGreaterThanOrEqual(30);
  });

  it('from the one file asked for gives the file and the seconds to wait', async () => {
    atlas.on(STAINING_URL, hangs).on(CPTAC_URL, fails(404));
    expect(
      await bench.runWithDownload({ genes: ['CEACAM5'], evidence: ['staining'] }, STAINING_URL),
    ).toMatchObject({
      code: JsonRpcErrorCode.ServiceUnavailable,
      reason: 'data_loading',
      message: 'The data file cancer_data is still loading. Repeat the call in 10 seconds.',
      data: { retryAfter: 10, retryable: true },
      recovery:
        'Wait the seconds in retryAfter, then repeat this same call. hpa_list_reference with topic data_status shows progress.',
    });
    expect(
      await bench.runWithDownload({ genes: ['CEACAM5'], evidence: ['tumor_vs_normal'] }, CPTAC_URL),
    ).toMatchObject({
      code: JsonRpcErrorCode.ServiceUnavailable,
      reason: 'data_load_failed',
      message: expect.stringContaining('The data file cancer_cptac could not be loaded.'),
      recovery:
        'Repeat the call after the seconds in retryAfter. hpa_list_reference with topic data_status names the file and the cause.',
    });
  });

  it('is the first one when no kind could be read', async () => {
    atlas.on(SEARCH_URL, fails(503)).on(STAINING_URL, fails(404)).on(CPTAC_URL, fails(404));
    expect(await bench.runWithDownload({ genes: ['CEACAM5'] }, CPTAC_URL)).toMatchObject({
      reason: 'upstream_unavailable',
    });
  });

  it('is the cancellation when the caller leaves, whatever was read', async () => {
    await loadFiles();
    atlas.on(SEARCH_URL, hangs);
    const caller = new AbortController();
    const call = bench.start({ genes: ['CEACAM5'] }, { signal: caller.signal });
    await until(() => atlas.requests.length > 0);
    caller.abort(new Error('The user pressed stop.'));
    expect(await settle(call)).toMatchObject({
      code: JsonRpcErrorCode.RequestCancelled,
      message: 'The user pressed stop.',
    });
  });
});

describe('a file that fails costs only its own evidence', () => {
  const input = { genes: ['CEACAM5'], cancer: 'pancreatic cancer' };

  it.each([
    [
      'tumor_vs_normal',
      ['cancer_data', STAINING_TSV],
      CPTAC_URL,
      fails(404),
      { reason: 'data_load_failed', retry_after: expect.any(Number) },
    ],
    [
      'staining',
      ['cancer_cptac', CPTAC_TSV],
      STAINING_URL,
      hangs,
      { reason: 'data_loading', retry_after: 10 },
    ],
  ] as const)('%s', async (evidence, loaded, url, reply, failure) => {
    await bench.readFiles(loaded);
    answerRecords();
    atlas.answerSearches(CANCER_TABLE).on(url, reply);
    const answer: Answer = answered(await bench.runWithDownload(input, url));
    expect(only(answer)).not.toHaveProperty(evidence);
    expect(Object.keys(answer.data.methods)).toHaveLength(3);
    const [missing] = answer.data.evidence_unavailable;
    expect(missing).toEqual({ evidence, ...failure });
    expect(answer.data.notice).toBe(
      `This answer lacks ${evidence}, which could not be read. Ask for it again in ${missing?.retry_after?.toLocaleString('en-US')} seconds by name in evidence.`,
    );
    expectSameSurfaces(asShown(answer));
  });
});

it('is read again, files included, when HPA moves to another release during the call', async () => {
  await loadFiles();
  answerRecords();
  const next = '27.0_2027-05-05';
  // The later file has CEACAM5 alone, and one patient more.
  const later = STAINING_TSV.split('\n')
    .filter((line) => !line.includes('\tALB\t'))
    .join('\n')
    .replace('pancreatic cancer\t4\t', 'pancreatic cancer\t5\t');
  await buildIndexFile(
    join(bench.folder.path, 'v1', next, 'cancer_data.db'),
    downloadOf('cancer_data', later, { identity: { file: 'cancer_data', release: next } }),
  );
  const cell = survivalHeader('Pancreatic Adenocarcinoma (TCGA)');
  atlas.on(
    SEARCH_URL,
    finds(CANCER_TABLE),
    finds({
      columns: TEST_SNAPSHOT.columns,
      rows: [cancerRow('CEACAM5', { [cell]: prognostic('unfavorable', 'potential', '1.00e-5') })],
    }),
  );
  const release = { version: '27.0', date: '2027-05-05' };
  bench.publish(release);

  const call = bench.start({
    genes: ['CEACAM5', 'XIST'],
    cancer: 'pancreatic cancer',
    evidence: ['survival', 'staining'],
  });
  await advanceUntil(() => atlas.urls.includes(GENE_TABLE_URL));
  const { getIndexStatus } = await import('@/services/index/index-store.js');
  await until(() => getIndexStatus(release).files.some(({ rows }) => rows === 20));
  const answer = answered(await settle(call)) as Answer;

  expect(only(answer).survival?.results[0]?.log_rank_p_text).toBe('1.00e-5');
  expect(only(answer).staining?.results).toMatchObject([{ high: 5, patients: 12 }]);
  expect(only(answer).page_url).toBe('https://v27.proteinatlas.org/ENSG00000105388-CEACAM5/cancer');
  expect(answer.data.release).toBe('27.0, 2027-05-05');
  expect(answer.data.credit).toMatch(/^Human Protein Atlas \(v27\.proteinatlas\.org\)/);
  expect(answer.data.notice).toContain('moved to release 27.0 during this call');
  expect(answer.data.notice?.split('lists none under "XIST"')).toHaveLength(2);
  expect(answer.text.split('**Notice:**')).toHaveLength(2);
  expect(answer.text.split('**Credit:**')).toHaveLength(2);
  expectSameSurfaces(asShown(answer));
});

// ── Paging and gene caps (#4, #7) ───────────────────────────────────────

describe('paging by gene and gene caps', () => {
  const pool = [...BUNDLED_SNAPSHOT.genes.keys()].filter((id) => id !== CEACAM5 && id !== ALB);
  const cancerCopies = (ids: readonly string[]) =>
    ids.map((id) => ({ ...cancerRow('CEACAM5'), Ensembl: id }));

  beforeEach(async () => {
    await loadFiles();
  });

  it('defaults to 5 genes when cancer is omitted and pages through deferred', async () => {
    const ids = pool.slice(0, 12);
    atlas.answerSearches({ ...CANCER_TABLE, rows: cancerCopies(ids) });
    const first = await bench.call({ genes: ids, evidence: ['survival', 'rna'] });
    expect(first.data.genes.map(({ ensembl_id }) => ensembl_id)).toEqual(ids.slice(0, 5));
    expect(first.data.deferred).toEqual(ids.slice(5));
    expect(first.data.notice).toContain('5 of 12');
    expect(first.data.notice).toContain('deferred');
    expect(readSearch(atlas.urls[0] ?? '').genes).toEqual(ids.slice(0, 5));
    expectSameSurfaces(asShown(first));

    const second = await bench.call({
      genes: first.data.deferred,
      evidence: ['survival', 'rna'],
    });
    expect(second.data.genes.map(({ ensembl_id }) => ensembl_id)).toEqual(ids.slice(5, 10));
    expect(second.data.deferred).toEqual(ids.slice(10));
    expectSameSurfaces(asShown(second));

    const third = await bench.call({
      genes: second.data.deferred,
      evidence: ['survival', 'rna'],
    });
    expect(third.data.genes.map(({ ensembl_id }) => ensembl_id)).toEqual(ids.slice(10));
    expect(third.data.deferred).toEqual([]);
    expect(third.data.notice).toBeUndefined();
    expectSameSurfaces(asShown(third));
  });

  it('reads all 12 genes with explicit limit 20 without cancer, and defaults to 20 with cancer', async () => {
    const ids = pool.slice(0, 12);
    atlas.answerSearches({ ...CANCER_TABLE, rows: cancerCopies(ids) });

    const allWithoutCancer = await bench.call({
      genes: ids,
      evidence: ['survival', 'rna'],
      limit: 20,
    });
    expect(allWithoutCancer.data.genes.map(({ ensembl_id }) => ensembl_id)).toEqual(ids);
    expect(allWithoutCancer.data.deferred).toEqual([]);
    expect(allWithoutCancer.data.notice).toBeUndefined();

    const allWithCancer = await bench.call({
      genes: ids,
      cancer: 'pancreatic cancer',
      evidence: ['survival', 'rna'],
    });
    expect(allWithCancer.data.genes.map(({ ensembl_id }) => ensembl_id)).toEqual(ids);
    expect(allWithCancer.data.deferred).toEqual([]);
    expect(allWithCancer.data.notice).toBeUndefined();

    const slicedWithCancer = await bench.call({
      genes: ids,
      cancer: 'pancreatic cancer',
      evidence: ['survival', 'rna'],
      limit: 5,
    });
    expect(slicedWithCancer.data.genes.map(({ ensembl_id }) => ensembl_id)).toEqual(
      ids.slice(0, 5),
    );
    expect(slicedWithCancer.data.deferred).toEqual(ids.slice(5));
    expect(slicedWithCancer.data.notice).toContain('deferred');
    expectSameSurfaces(asShown(slicedWithCancer));
  });

  it('clamps limit over 20 without mentioning next_offset and validates limit inputs', async () => {
    const ids = pool.slice(0, 12);
    atlas.answerSearches({ ...CANCER_TABLE, rows: cancerCopies(ids) });

    const clamped = await bench.call({
      genes: ids,
      evidence: ['survival', 'rna'],
      limit: 50,
    });
    expect(clamped.data.genes).toHaveLength(12);
    expect(clamped.data.deferred).toEqual([]);
    expect(clamped.data.notice).toBe('limit was 50; this tool returns at most 20 genes per call.');
    expect(clamped.data.notice).not.toContain('next_offset');

    const stringLimit = await bench.call({
      genes: ids,
      evidence: ['survival', 'rna'],
      limit: '5' as never,
    });
    expect(stringLimit.data.genes).toHaveLength(5);
    expect(stringLimit.data.deferred).toHaveLength(7);

    for (const bad of [0, -1, 1.5, 'ten']) {
      const failure = await bench.fail({ genes: ['CEACAM5'], limit: bad });
      expect(failure.code).toBe(JsonRpcErrorCode.InvalidParams);
    }
  });

  it('defers genes past limit and past the 20-gene cap in input order while keeping unresolved inputs', async () => {
    const ids = pool.slice(0, 25);
    atlas.answerSearches({ ...CANCER_TABLE, rows: cancerCopies(ids) });

    const noCancer = await bench.call({
      genes: ['p21', 'XIST', ...ids],
      evidence: ['survival', 'rna'],
    });
    expect(noCancer.data.genes.map(({ ensembl_id }) => ensembl_id)).toEqual(ids.slice(0, 5));
    expect(noCancer.data.deferred).toEqual(ids.slice(5));
    expect(noCancer.data.candidates).toMatchObject([{ input: 'p21' }]);
    expect(noCancer.data.not_found).toMatchObject([{ input: 'XIST' }]);
    expect(noCancer.data.notice).toContain('deferred');
    expect(readSearch(atlas.urls[0] ?? '').genes).toEqual(ids.slice(0, 5));
    expectSameSurfaces(asShown(noCancer));

    const withCancer = await bench.call({
      genes: ids,
      cancer: 'pancreatic cancer',
      evidence: ['survival', 'rna'],
    });
    expect(withCancer.data.genes.map(({ ensembl_id }) => ensembl_id)).toEqual(ids.slice(0, 20));
    expect(withCancer.data.deferred).toEqual(ids.slice(20));
    expectSameSurfaces(asShown(withCancer));
  });

  it('counts aliases of one gene once before applying the 20-gene cap and rejects > 1,000 raw inputs', async () => {
    const ids = [CEACAM5, ALB, ...pool.slice(0, 18)];
    atlas.answerSearches({ ...CANCER_TABLE, rows: copiesOf('CEACAM5', ids) });
    // 25 raw strings resolving to 20 distinct genes.
    const raw = [
      'CEACAM5',
      'P06731',
      'ceacam5',
      'ALB',
      'P02768',
      'alb',
      'ENSG00000163631.18',
      ...pool.slice(0, 18),
    ];
    expect(raw).toHaveLength(25);
    const answer = await bench.call({
      genes: raw,
      cancer: 'pancreatic cancer',
      evidence: ['survival', 'rna'],
    });
    expect(answer.data.genes).toHaveLength(20);
    expect(answer.data.deferred).toEqual([]);
    expect(answer.data.notice).toBeUndefined();

    const tooManyRaw = [...BUNDLED_SNAPSHOT.genes.keys()].slice(0, 1001);
    const failure = await bench.fail({ genes: tooManyRaw });
    expect(failure.code).toBe(JsonRpcErrorCode.InvalidParams);

    const splitIds = [...BUNDLED_SNAPSHOT.genes.keys()].slice(0, 1002);
    const pairs = Array.from(
      { length: 501 },
      (_, i) => `${splitIds[i * 2]}, ${splitIds[i * 2 + 1]}`,
    );
    const before = atlas.requests.length;
    const splitFailure = await bench.fail({ genes: pairs });
    expect(splitFailure.code).toBe(JsonRpcErrorCode.InvalidParams);
    expect(atlas.requests).toHaveLength(before);
  });

  it('splits array comma lists, preserves lone comma descriptions, defers past 20 after splitting, and exposes candidate uniprot', async () => {
    const MUC16 = 'ENSG00000181143';
    const ids = pool.slice(0, 22);
    atlas.answerSearches({ ...CANCER_TABLE, rows: cancerCopies([...ids, MUC16, ALB]) });

    const mixed = await bench.call({
      genes: ['Mucin 16, cell surface associated; ALB'],
      cancer: 'pancreatic cancer',
      evidence: ['survival', 'rna'],
    });
    expect(mixed.data.genes.map(({ symbol }) => symbol)).toEqual(['MUC16', 'ALB']);
    expectSameSurfaces(asShown(mixed));

    const pairs = Array.from({ length: 11 }, (_, i) => `${ids[i * 2]}, ${ids[i * 2 + 1]}`);
    const capped = await bench.call({
      genes: pairs,
      cancer: 'pancreatic cancer',
      evidence: ['survival', 'rna'],
    });
    expect(capped.data.genes).toHaveLength(20);
    expect(capped.data.deferred).toEqual(ids.slice(20));
    expectSameSurfaces(asShown(capped));

    const ambig = await bench.call({ genes: ['MATR3', 'TBCE'] });
    expect(ambig.data.candidates[0]?.matches[0]?.uniprot).toEqual(['P43243']);
    expect(ambig.data.notice).toContain(
      '"MATR3" names 2 genes; pass one of the Ensembl IDs in candidates.',
    );
    expect(ambig.data.notice).toContain(
      '"TBCE" names 2 records that HPA does not tell apart; pass both Ensembl IDs in candidates in one call.',
    );
    expectSameSurfaces(asShown(ambig));
  });
});

describe('with HPA_CLAMP_LIMITS=false', () => {
  const strict = useTool(load, { env: { HPA_CLAMP_LIMITS: 'false' } });
  const pool = [...BUNDLED_SNAPSHOT.genes.keys()].filter((id) => id !== CEACAM5 && id !== ALB);

  beforeEach(() => strict.readFiles(['cancer_cptac', CPTAC_TSV], ['cancer_data', STAINING_TSV]));

  it('succeeds on 12 resolved genes without cancer or limit by reading 5 and deferring 7', async () => {
    const ids = pool.slice(0, 12);
    strict.atlas.answerSearches({
      ...CANCER_TABLE,
      rows: ids.map((id) => ({ ...cancerRow('CEACAM5'), Ensembl: id })),
    });
    const answer = await strict.call({ genes: ids, evidence: ['survival', 'rna'] });
    expect(answer.data.genes.map(({ ensembl_id }) => ensembl_id)).toEqual(ids.slice(0, 5));
    expect(answer.data.deferred).toEqual(ids.slice(5));
  });

  it('refuses explicit limit > 20 as limit_too_large without mentioning offset', async () => {
    const failure = await strict.fail({
      genes: ['CEACAM5'],
      evidence: ['survival', 'rna'],
      limit: 50,
    });
    expect(failure).toMatchObject({
      code: JsonRpcErrorCode.ValidationError,
      reason: 'limit_too_large',
      message: 'limit was 50, and this tool returns at most 20 genes per call.',
      data: { requested: 50, cap: 20 },
    });
    expect(String(failure.recovery)).toContain('20');
    expect(String(failure.recovery)).not.toContain('offset');
    expect(strict.atlas.requests).toEqual([]);
  });

  it('refuses > 20 resolved genes as too_many_genes regardless of cancer or limit', async () => {
    const ids = pool.slice(0, 25);
    for (const extra of [{}, { cancer: 'pancreatic cancer' }, { limit: 5 }]) {
      const failure = await strict.fail({ genes: ids, evidence: ['survival', 'rna'], ...extra });
      expect(failure).toMatchObject({
        code: JsonRpcErrorCode.ValidationError,
        reason: 'too_many_genes',
        message: '25 genes were given, and this tool reads at most 20 per call.',
        data: { requested: 25, cap: 20 },
      });
      expect(String(failure.recovery)).toContain('20');
    }
    const splitPairs = Array.from({ length: 11 }, (_, i) => `${ids[i * 2]}, ${ids[i * 2 + 1]}`);
    const splitFailure = await strict.fail({ genes: splitPairs, evidence: ['survival', 'rna'] });
    expect(splitFailure).toMatchObject({
      code: JsonRpcErrorCode.ValidationError,
      reason: 'too_many_genes',
      data: { requested: 22, cap: 20 },
    });
    expect(strict.atlas.requests).toEqual([]);
  });

  it('accepts > 20 raw inputs that resolve to <= 20 distinct genes', async () => {
    const ids = [CEACAM5, ALB, ...pool.slice(0, 18)];
    strict.atlas.answerSearches({ ...CANCER_TABLE, rows: copiesOf('CEACAM5', ids) });
    const raw = [
      'CEACAM5',
      'P06731',
      'ceacam5',
      'ALB',
      'P02768',
      'alb',
      'ENSG00000163631.18',
      ...pool.slice(0, 18),
    ];
    const answer = await strict.call({
      genes: raw,
      cancer: 'pancreatic cancer',
      evidence: ['survival', 'rna'],
    });
    expect(answer.data.genes).toHaveLength(20);
    expect(answer.data.deferred).toEqual([]);
  });
});
