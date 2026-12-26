/**
 * @fileoverview End-to-end tool tests for `hpa_find_cell_lines`: metadata, TCGA
 * comparison defaults and tie-breaks, casing fold, uncompared groups, single-call
 * expression fetch, gene cap / deferred, paging, error contracts, and Markdown parity.
 * @module tests/tools/find-cell-lines.test
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { fails, SEARCH_URL, sends } from '../helpers/fake-atlas.js';
import { expectSameSurfaces } from '../helpers/surfaces.js';
import { HPA_CREDIT, RELEASE_LINE, useTool } from '../helpers/tool-bench.js';

const load = async () =>
  (await import('@/mcp-server/tools/definitions/find-cell-lines.tool.js')).findCellLinesTool;

/** Real HPA release 26.0 `cell_RNA_pancreatic_cancer` values for MSLN across the fixture lines. */
const MSLN_PANCREATIC: readonly Record<string, string>[] = [
  {
    Gene: 'MSLN',
    Ensembl: 'ENSG00000102854',
    'Cell line RNA - Capan-1 [nTPM]': '16.7',
    'Cell line RNA - Panc 05.04 [nTPM]': '93.9',
    'Cell line RNA - CFPAC-1 [nTPM]': '54.7',
    'Cell line RNA - HPAF-II [nTPM]': '302.3',
    'Cell line RNA - HuP-T4 [nTPM]': '70.8',
    'Cell line RNA - HPAC [nTPM]': '758.4',
    'Cell line RNA - CAPAN-2 [nTPM]': '497.5',
    'Cell line RNA - QGP-1 [nTPM]': '0.0',
  },
];

const CELL_LINE_CREDIT = 'Cell lines: Jin H et al., Nat Commun 2023';
const TCGA_CREDIT = 'Cell line tumor comparisons are based on TCGA data.';

describe('hpa_find_cell_lines', () => {
  const bench = useTool(load);

  beforeEach(async () => {
    await bench.readFiles('rna_cell_lines', 'rna_cell_line_tcga_comparison');
  });

  describe('ranking, tie-breaking, and metadata', () => {
    it('ranks Pancreatic cancer by PAAD rank, breaking rank ties by enrichment score, with zero search requests', async () => {
      const answer = await bench.call({ cancer: 'pancreatic cancer' });
      expect(answer.data).toMatchObject({
        cancer: 'Pancreatic cancer',
        compared_to: { code: 'PAAD', name: 'Pancreatic Adenocarcinoma' },
        available_comparisons: [{ code: 'PAAD', name: 'Pancreatic Adenocarcinoma' }],
        total: 8,
        genes: [],
        deferred: [],
        candidates: [],
        not_found: [],
        release: RELEASE_LINE,
      });
      expect(answer.data.comparability).toBeUndefined();
      // HuP-T4 and HPAF-II tie at Rank 4; HuP-T4 has higher NES (1.867 > 1.851).
      expect(answer.data.cell_lines.map(({ cell_line }) => cell_line)).toEqual([
        'Capan-1',
        'Panc 05.04',
        'CFPAC-1',
        'HuP-T4',
        'HPAF-II',
        'CAPAN-2',
        'HPAC',
        'QGP-1',
      ]);
      // Blank Disease subtype on CAPAN-2 stays omitted.
      const capan2 = answer.data.cell_lines.find(({ cell_line }) => cell_line === 'CAPAN-2');
      expect(capan2).not.toHaveProperty('disease_subtype');
      expect(answer.data.credit).toContain(HPA_CREDIT);
      expect(answer.data.credit).toContain(CELL_LINE_CREDIT);
      expect(answer.data.credit).toContain(TCGA_CREDIT);
      expect(bench.atlas.requests).toEqual([]);
      expectSameSurfaces(answer);
    });

    it('folds Head and Neck cancer to Head and neck cancer and escapes underscore collection sites', async () => {
      const lower = await bench.call({ cancer: 'Head and neck cancer' });
      const upper = await bench.call({ cancer: 'Head and Neck cancer' });
      expect(lower.data.cancer).toBe('Head and neck cancer');
      expect(lower.data.cell_lines).toEqual(upper.data.cell_lines);
      expect(lower.data.cell_lines.map(({ cell_line }) => cell_line)).toEqual(['A-253', 'BICR 10']);
      // Raw HPA underscore value preserved in structuredContent and escaped in Markdown.
      expect(lower.data.cell_lines[1]).toMatchObject({
        cell_line: 'BICR 10',
        sample_collection_site: 'Upper_aerodigestive_tract',
      });
      expect(lower.data.cell_lines[1]).not.toHaveProperty('patient');
      expectSameSurfaces(lower);
    });

    it('defaults Breast cancer to BRCA, sorts KPL-4 last while preserving its GBM/LGG comparisons', async () => {
      const answer = await bench.call({ cancer: 'breast cancer' });
      expect(answer.data.compared_to).toEqual({
        code: 'BRCA',
        name: 'Breast Invasive Carcinoma',
      });
      expect(answer.data.available_comparisons.map(({ code }) => code)).toEqual([
        'BRCA',
        'GBM',
        'LGG',
      ]);
      expect(answer.data.cell_lines.map(({ cell_line }) => cell_line)).toEqual([
        'BT-483',
        'MDA-MB-361',
        'CAMA-1',
        'KPL-4',
      ]);
      const kpl4 = answer.data.cell_lines[3];
      expect(kpl4?.comparisons.map(({ tcga_code }) => tcga_code)).toEqual(['LGG', 'GBM']);
      expect(answer.data.notice).toContain('KPL-4');
      expect(answer.data.notice).toContain('no BRCA comparison');
      expectSameSurfaces(answer);

      // Explicit compare_to accepts full TCGA study name (case/punctuation folded).
      const byLgg = await bench.call({
        cancer: 'breast cancer',
        compare_to: 'Brain Lower Grade Glioma',
      });
      expect(byLgg.data.compared_to).toEqual({
        code: 'LGG',
        name: 'Brain Lower Grade Glioma',
      });
      expect(byLgg.data.cell_lines[0]?.cell_line).toBe('KPL-4');
      expect(byLgg.data.notice).toContain('3 of 4 lines in Breast cancer have no LGG comparison');
      expectSameSurfaces(byLgg);
    });

    it.each([
      ['Kidney cancer', 'KIRC', 'Kidney Renal Clear Cell Carcinoma', ['769-P', '786-O']],
      ['Lung cancer', 'LUAD', 'Lung Adenocarcinoma', ['A-549', 'A-427']],
      ['bowel cancer', 'COAD', 'Colon Adenocarcinoma', ['C170', 'C2BBe1']],
      ['Brain cancer', 'GBM', 'Glioblastoma Multiforme', ['8-MG-BA', '42-MG-BA']],
    ])('breaks exact multi-TCGA ties for %s to %s', async (cancer, code, name, order) => {
      const answer = await bench.call({ cancer });
      expect(answer.data.compared_to).toEqual({ code, name });
      expect(answer.data.cell_lines.map(({ cell_line }) => cell_line)).toEqual(order);
      expectSameSurfaces(answer);
    });

    it('lets compare_to override a tied group default (case-insensitive code)', async () => {
      const answer = await bench.call({ cancer: 'lung cancer', compare_to: 'lusc' });
      expect(answer.data.compared_to).toEqual({
        code: 'LUSC',
        name: 'Lung Squamous Cell Carcinoma',
      });
      expect(answer.data.cell_lines.map(({ cell_line }) => cell_line)).toEqual(['A-427', 'A-549']);
      expectSameSurfaces(answer);
    });

    it.each([
      ['Bile duct cancer', 'CHOL', 'Cholangiocarcinoma'],
      ['Esophageal cancer', 'ESCA', 'Esophageal Carcinoma'],
      ['leukaemia', 'LAML', 'Acute Myeloid Leukemia'],
      ['Sarcoma', 'SARC', 'Sarcoma'],
    ])(
      'resolves extra TCGA study names outside CANCERS[].tcga for %s (%s)',
      async (cancer, code, name) => {
        const answer = await bench.call({ cancer });
        expect(answer.data.compared_to).toEqual({ code, name });
        expect(answer.data.cell_lines[0]?.comparisons[0]).toMatchObject({
          tcga_code: code,
          tcga_name: name,
        });
        expectSameSurfaces(answer);
      },
    );

    it('handles uncompared groups with empty comparisons, name sort, notice, and no TCGA credit', async () => {
      const lymphoma = await bench.call({ cancer: 'lymphoma' });
      expect(lymphoma.data.compared_to).toBeUndefined();
      expect(lymphoma.data.available_comparisons).toEqual([]);
      expect(lymphoma.data.cell_lines.map(({ cell_line }) => cell_line)).toEqual([
        'A3/Kawakami',
        'A4/Fukuda',
      ]);
      expect(lymphoma.data.cell_lines.every(({ comparisons }) => comparisons.length === 0)).toBe(
        true,
      );
      expect(lymphoma.data.notice).toContain('no TCGA tumor comparisons for Lymphoma');
      expect(lymphoma.data.credit).toContain(CELL_LINE_CREDIT);
      expect(lymphoma.data.credit).not.toContain('TCGA');
      expectSameSurfaces(lymphoma);

      // Non-cancerous and Uncategorized keep cancer_cell_line=false and omit blank Cellosaurus ID.
      const uncat = await bench.call({ cancer: 'Uncategorized' });
      expect(uncat.data.cell_lines).toEqual([
        {
          cell_line: 'AF22',
          cancer_cell_line: false,
          primary_disease: 'Uncategorized',
          patient: 'Female, 36',
          comparisons: [],
        },
      ]);
      expectSameSurfaces(uncat);
    });
  });

  describe('gene expression and sorting', () => {
    it('fetches cell_RNA_<group> in one request, sorts by expression desc, keeps 0.0, omits unmeasured', async () => {
      const mslnPartial = {
        ...MSLN_PANCREATIC[0],
        // Remove CFPAC-1 to test unmeasured omission (must NOT become 0).
      };
      delete mslnPartial['Cell line RNA - CFPAC-1 [nTPM]'];
      bench.atlas.on(SEARCH_URL, sends(JSON.stringify([mslnPartial])));

      const answer = await bench.call({
        cancer: 'pancreatic cancer',
        genes: ['MSLN'],
        sort: 'expression',
      });
      expect(bench.atlas.requests).toHaveLength(1);
      const url = new URL(bench.atlas.urls[0] ?? '');
      expect(url.searchParams.get('columns')).toBe('eg,cell_RNA_pancreatic_cancer');
      expect(url.searchParams.get('search')).toBe('external_id:ENSG00000102854');

      expect(answer.data.cell_lines.map(({ cell_line }) => cell_line)).toEqual([
        'HPAC',
        'CAPAN-2',
        'HPAF-II',
        'Panc 05.04',
        'HuP-T4',
        'Capan-1',
        'QGP-1',
        'CFPAC-1', // Unmeasured sorts last!
      ]);
      expect(answer.data.cell_lines[0]?.expression).toEqual([
        { symbol: 'MSLN', ensembl_id: 'ENSG00000102854', ntpm: 758.4 },
      ]);
      expect(answer.data.cell_lines[6]?.expression).toEqual([
        { symbol: 'MSLN', ensembl_id: 'ENSG00000102854', ntpm: 0 },
      ]);
      expect(answer.data.cell_lines[7]?.expression).toEqual([]);
      expect(answer.data.comparability).toContain('Compare names inside this block only.');
      expect(answer.data.genes[0]).toMatchObject({
        symbol: 'MSLN',
        ensembl_id: 'ENSG00000102854',
        page_url: 'https://v26.proteinatlas.org/ENSG00000102854-MSLN/cell+line',
      });
      expectSameSurfaces(answer);
    });

    it('sorts an uncompared group by expression by default when genes are given', async () => {
      bench.atlas.on(
        SEARCH_URL,
        sends(
          JSON.stringify([
            {
              Gene: 'MSLN',
              Ensembl: 'ENSG00000102854',
              'Cell line RNA - A3/Kawakami [nTPM]': '1.2',
              'Cell line RNA - A4/Fukuda [nTPM]': '14.5',
            },
          ]),
        ),
      );
      const answer = await bench.call({ cancer: 'lymphoma', genes: ['MSLN'] });
      expect(answer.data.cell_lines.map(({ cell_line }) => cell_line)).toEqual([
        'A4/Fukuda',
        'A3/Kawakami',
      ]);
      expect(answer.data.notice).toContain('no TCGA tumor comparisons for Lymphoma');
      expectSameSurfaces(answer);
    });

    it('falls back from sort expression with a notice when no requested gene resolves, issuing 0 search calls', async () => {
      const compared = await bench.call({
        cancer: 'pancreatic cancer',
        genes: ['NOTAREALGENE999'],
        sort: 'expression',
      });
      expect(bench.atlas.requests).toEqual([]);
      expect(compared.data.not_found).toHaveLength(1);
      expect(compared.data.cell_lines[0]?.cell_line).toBe('Capan-1');
      expect(compared.data.notice).toContain(
        'sort "expression" needs a resolved gene; sorted by PAAD rank instead.',
      );
      expect(compared.data.comparability).toBeUndefined();
      expectSameSurfaces(compared);

      const uncompared = await bench.call({
        cancer: 'lymphoma',
        genes: ['NOTAREALGENE999'],
        sort: 'expression',
      });
      expect(uncompared.data.cell_lines[0]?.cell_line).toBe('A3/Kawakami');
      expect(uncompared.data.notice).toContain('sorted by cell line name instead.');
      expectSameSurfaces(uncompared);
    });

    it('caps resolved genes at 10 and lists the rest in deferred with a notice', async () => {
      const twelveGenes = [
        'MSLN',
        'TP53',
        'EGFR',
        'KRAS',
        'BRCA1',
        'BRCA2',
        'ERBB2',
        'CDH1',
        'MYC',
        'PTEN',
        'ALK',
        'MET',
      ];
      bench.atlas.on(SEARCH_URL, (request) => {
        const search = new URL(request.url).searchParams.get('search') ?? '';
        const ids = search
          .replace(/^external_id:/, '')
          .split(',')
          .filter(Boolean);
        return new Response(
          JSON.stringify(
            ids.map((id, i) => ({
              Gene: twelveGenes[i] ?? id,
              Ensembl: id,
              'Cell line RNA - HPAC [nTPM]': String(100 - i),
            })),
          ),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      });

      const answer = await bench.call({
        cancer: 'pancreatic cancer',
        genes: twelveGenes,
      });
      expect(bench.atlas.requests).toHaveLength(1);
      expect(answer.data.genes).toHaveLength(10);
      expect(answer.data.deferred).toHaveLength(2);
      expect(answer.data.notice).toContain('at most 10 genes per call');
      expectSameSurfaces(answer);
    });
  });

  describe('paging and boundaries', () => {
    it('pages through results with limit/offset and notices offset past end', async () => {
      const page1 = await bench.call({ cancer: 'pancreatic cancer', limit: 3, offset: 0 });
      expect(page1.data.cell_lines.map(({ cell_line }) => cell_line)).toEqual([
        'Capan-1',
        'Panc 05.04',
        'CFPAC-1',
      ]);
      expect(page1.data.total).toBe(8);
      expect(page1.data.next_offset).toBe(3);
      expectSameSurfaces(page1);

      const page2 = await bench.call({ cancer: 'pancreatic cancer', limit: 3, offset: 3 });
      expect(page2.data.cell_lines.map(({ cell_line }) => cell_line)).toEqual([
        'HuP-T4',
        'HPAF-II',
        'CAPAN-2',
      ]);
      expect(page2.data.next_offset).toBe(6);

      const page3 = await bench.call({ cancer: 'pancreatic cancer', limit: 3, offset: 6 });
      expect(page3.data.cell_lines.map(({ cell_line }) => cell_line)).toEqual(['HPAC', 'QGP-1']);
      expect(page3.data.next_offset).toBeUndefined();

      const pastEnd = await bench.call({ cancer: 'pancreatic cancer', limit: 3, offset: 20 });
      expect(pastEnd.data.cell_lines).toEqual([]);
      expect(pastEnd.data.next_offset).toBeUndefined();
      expect(pastEnd.data.notice).toContain('offset 20 is past the end: the total is 8.');
      expectSameSurfaces(pastEnd);
    });

    it('clamps limit over 1,000 with a notice by default', async () => {
      const answer = await bench.call({ cancer: 'pancreatic cancer', limit: 2500 });
      expect(answer.data.notice).toContain(
        'limit was 2,500; this tool returns at most 1,000 per call.',
      );
      expectSameSurfaces(answer);
    });
  });

  describe('error contracts', () => {
    it('fails with unknown_name (topic cell_lines) for unknown cancer group', async () => {
      const failure = await bench.fail({ cancer: 'not a real cancer' });
      expect(failure).toMatchObject({
        reason: 'unknown_name',
        data: { field: 'cancer', topic: 'cell_lines' },
      });
    });

    it('fails with invalid_compare_to listing available TCGA codes for a compared group', async () => {
      const failure = await bench.fail({ cancer: 'lung cancer', compare_to: 'PAAD' });
      expect(failure).toMatchObject({
        reason: 'invalid_compare_to',
        data: {
          field: 'compare_to',
          value: 'PAAD',
          cancer: 'Lung cancer',
          available: ['LUAD', 'LUSC'],
        },
      });
      expect(failure.message).toContain('LUAD (Lung Adenocarcinoma)');
      expect(failure.message).toContain('LUSC (Lung Squamous Cell Carcinoma)');
    });

    it('fails with invalid_compare_to explaining no comparisons for an uncompared group', async () => {
      const failure = await bench.fail({ cancer: 'lymphoma', compare_to: 'LAML' });
      expect(failure).toMatchObject({
        reason: 'invalid_compare_to',
        data: {
          field: 'compare_to',
          value: 'LAML',
          cancer: 'Lymphoma',
          available: [],
        },
      });
      expect(failure.message).toContain('no TCGA tumor comparisons for Lymphoma');
    });

    it('surfaces upstream_unavailable when the expression search fails', async () => {
      bench.atlas.on(SEARCH_URL, fails(503));
      const failure = await bench.fail({ cancer: 'pancreatic cancer', genes: ['MSLN'] });
      expect(failure.reason).toBe('upstream_unavailable');
    });

    it('reports ambiguous gene synonyms in candidates alongside resolved genes', async () => {
      bench.atlas.on(SEARCH_URL, sends(JSON.stringify(MSLN_PANCREATIC)));
      // `P-gp` is a synonym of ABCB1 while `PGP` is another gene, producing a candidate entry.
      const answer = await bench.call({
        cancer: 'pancreatic cancer',
        genes: ['MSLN', 'P-gp'],
      });
      expect(answer.data.genes.map(({ symbol }) => symbol)).toEqual(['MSLN']);
      expect(answer.data.candidates).toHaveLength(1);
      expect(answer.data.candidates[0]?.input).toBe('P-gp');
      expectSameSurfaces(answer);
    });

    it('omits ranked-by notice and unused compare_to filter on multi-TCGA groups sorted by name or expression', async () => {
      const byName = await bench.call({ cancer: 'breast cancer', sort: 'name' });
      expect(byName.data.notice).toBeUndefined();
      expect(byName.data).toMatchObject({
        applied_filters: 'cancer "Breast cancer"',
        compared_to: {
          code: 'BRCA',
          name: 'Breast Invasive Carcinoma',
        },
      });
      expectSameSurfaces(byName);

      const breastUrl =
        'https://www.proteinatlas.org/api/search_download.php?search=external_id:ENSG00000102854&format=json&columns=eg,cell_RNA_breast_cancer&compress=no';
      bench.atlas.on(
        breastUrl,
        sends(
          JSON.stringify([{ Ensembl: 'ENSG00000102854', 'Cell line RNA - BT-483 [nTPM]': 12.4 }]),
        ),
      );
      const byExpr = await bench.call({
        cancer: 'breast cancer',
        genes: ['MSLN'],
        sort: 'expression',
      });
      expect(byExpr.data.notice ?? '').not.toContain('ranked by');
      expect(byExpr.data.notice ?? '').not.toContain('Pass compare_to');
      expect(byExpr.data).toMatchObject({
        applied_filters: 'cancer "Breast cancer"; genes (MSLN)',
      });
      expectSameSurfaces(byExpr);
    });

    it('explains the fallback sort when explicit sort rank is requested on an uncompared group', async () => {
      const noGenes = await bench.call({ cancer: 'lymphoma', sort: 'rank' });
      expect(noGenes.data.notice).toContain('Sorted by cell line name instead.');
      expectSameSurfaces(noGenes);

      const lymphomaUrl =
        'https://www.proteinatlas.org/api/search_download.php?search=external_id:ENSG00000102854&format=json&columns=eg,cell_RNA_lymphoma&compress=no';
      bench.atlas.on(
        lymphomaUrl,
        sends(
          JSON.stringify([{ Ensembl: 'ENSG00000102854', 'Cell line RNA - Daudi [nTPM]': 3.5 }]),
        ),
      );
      const withGenes = await bench.call({
        cancer: 'lymphoma',
        genes: ['MSLN'],
        sort: 'rank',
      });
      expect(withGenes.data.notice).toContain('Sorted by expression of MSLN instead.');
      expectSameSurfaces(withGenes);
    });
  });

  describe('aliases, broader-group resolution, and cohort pre-selection', () => {
    it.each([
      ['cholangiocarcinoma', 'Bile duct cancer', 'CHOL'],
      ['oesophageal cancer', 'Esophageal cancer', 'ESCA'],
      ['breast carcinoma', 'Breast cancer', 'BRCA'],
    ])(
      'resolves exact 1:1 alias %s to %s with no broader-group notice',
      async (input, expectedGroup, expectedCode) => {
        const answer = await bench.call({ cancer: input });
        expect(answer.data.cancer).toBe(expectedGroup);
        expect(answer.data.compared_to?.code).toBe(expectedCode);
        expect(answer.data.notice ?? '').not.toContain('disease_subtype');
        expectSameSurfaces(answer);
      },
    );

    it.each([
      ['rectal cancer', 'Colorectal cancer', 'READ', 'Rectum Adenocarcinoma', ['C170', 'C2BBe1']],
      ['READ', 'Colorectal cancer', 'READ', 'Rectum Adenocarcinoma', ['C170', 'C2BBe1']],
      ['LUSC', 'Lung cancer', 'LUSC', 'Lung Squamous Cell Carcinoma', ['A-427', 'A-549']],
      [
        'KIRP',
        'Kidney cancer',
        'KIRP',
        'Kidney Renal Papillary Cell Carcinoma',
        ['769-P', '786-O'],
      ],
      ['LGG', 'Brain cancer', 'LGG', 'Brain Lower Grade Glioma', ['8-MG-BA', '42-MG-BA']],
    ])(
      'pre-selects %s cohort %s on multi-cohort group %s with a broader-group notice',
      async (input, expectedGroup, code, name, order) => {
        const answer = await bench.call({ cancer: input });
        expect(answer.data.cancer).toBe(expectedGroup);
        expect(answer.data.compared_to).toEqual({ code, name });
        expect(answer.data.cell_lines.map(({ cell_line }) => cell_line)).toEqual(order);
        expect(answer.data.notice).toContain(expectedGroup);
        expect(answer.data.notice).toContain('disease_subtype');
        expect(answer.data).toMatchObject({
          applied_filters: expect.stringContaining(`compare_to ${code} (${name})`),
        });
        expectSameSurfaces(answer);
      },
    );

    it('lets explicit compare_to override the cohort pre-selected by a narrower cancer input', async () => {
      const overridden = await bench.call({ cancer: 'rectal cancer', compare_to: 'COAD' });
      expect(overridden.data.cancer).toBe('Colorectal cancer');
      expect(overridden.data.compared_to).toEqual({ code: 'COAD', name: 'Colon Adenocarcinoma' });
      expect(overridden.data.notice).toContain('disease_subtype');
      expect(overridden.data.notice).not.toContain('Pass compare_to');
      expectSameSurfaces(overridden);

      const invalid = await bench.fail({ cancer: 'rectal cancer', compare_to: 'PAAD' });
      expect(invalid).toMatchObject({
        reason: 'invalid_compare_to',
        data: { available: ['COAD', 'READ'] },
      });
    });

    it('resolves common subtypes to their broader group and keeps uncompared groups working', async () => {
      const nsclc = await bench.call({ cancer: 'NSCLC' });
      expect(nsclc.data.cancer).toBe('Lung cancer');
      expect(nsclc.data.compared_to?.code).toBe('LUAD');
      expect(nsclc.data.notice).toContain('disease_subtype');
      expectSameSurfaces(nsclc);

      const dlbcl = await bench.call({ cancer: 'DLBCL' });
      expect(dlbcl.data.cancer).toBe('Lymphoma');
      expect(dlbcl.data.compared_to).toBeUndefined();
      expect(dlbcl.data.notice).toContain('disease_subtype');
      expect(dlbcl.data.notice).toContain('no TCGA tumor comparisons for Lymphoma');
      expectSameSurfaces(dlbcl);
    });

    it('refuses carcinoid with unknown_name (topic cell_lines) and no misleading suggestion', async () => {
      const failure = await bench.fail({ cancer: 'carcinoid' });
      expect(failure).toMatchObject({
        reason: 'unknown_name',
        data: { field: 'cancer', value: 'carcinoid', topic: 'cell_lines', nearest: [] },
      });
      expect(failure.message).not.toContain('Did you mean');
    });
  });
});

describe('hpa_find_cell_lines with HPA_CLAMP_LIMITS=false', () => {
  const bench = useTool(load, { env: { HPA_CLAMP_LIMITS: 'false' } });

  beforeEach(async () => {
    await bench.readFiles('rna_cell_lines', 'rna_cell_line_tcga_comparison');
  });

  it('refuses limit over 1,000 with limit_too_large', async () => {
    const failure = await bench.fail({ cancer: 'pancreatic cancer', limit: 1500 });
    expect(failure).toMatchObject({
      reason: 'limit_too_large',
      data: { requested: 1500, cap: 1000 },
    });
  });

  it('refuses more than 10 resolved genes with too_many_genes before any upstream search', async () => {
    const failure = await bench.fail({
      cancer: 'pancreatic cancer',
      genes: [
        'MSLN',
        'TP53',
        'EGFR',
        'KRAS',
        'BRCA1',
        'BRCA2',
        'ERBB2',
        'CDH1',
        'MYC',
        'PTEN',
        'ALK',
      ],
    });
    expect(failure).toMatchObject({
      reason: 'too_many_genes',
      data: { requested: 11, cap: 10 },
    });
    expect(bench.atlas.requests).toEqual([]);
  });
});

describe('hpa_find_cell_lines when data files fail to load', () => {
  const bench = useTool(load);

  it('surfaces data_load_failed when a cell-line archive cannot be downloaded', async () => {
    const cellLinesUrl = 'https://www.proteinatlas.org/download/tsv/rna_cell_lines.tsv.zip';
    bench.atlas.on(cellLinesUrl, fails(404));
    bench.atlas.on(
      'https://www.proteinatlas.org/download/tsv/rna_cell_line_tcga_comparison.tsv.zip',
      fails(404),
    );
    const result = await bench.runWithDownload({ cancer: 'pancreatic cancer' }, cellLinesUrl);
    expect('code' in result && result.reason).toBe('data_load_failed');
  });
});
