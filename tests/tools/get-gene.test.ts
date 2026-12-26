/**
 * @fileoverview Tests for `hpa_get_gene`: the profile, each section, and what is left
 * of an answer when a section can't be read.
 * @module tests/tools/get-gene.test
 */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { describe, expect, it } from 'vitest';
import { describeProfile } from '@/mcp-server/tools/gene/gene-profile.js';
import { describePartners, describeRecord } from '@/mcp-server/tools/gene/gene-sections.js';
import { parseGeneRecord } from '@/services/atlas/record-parser.js';
import type { SearchRow } from '@/services/atlas/types.js';
import { parseAdvancedQuery } from '@/services/vocabulary/advanced-query.js';
import { ATLAS_TABLE, atlasRow, copiesOf } from '../helpers/atlas-rows.js';
import { BUNDLED_SNAPSHOT } from '../helpers/bundled-snapshot.js';
import { settle, until } from '../helpers/clock.js';
import { fails, finds, hangs, type Reply, SEARCH_URL, sends } from '../helpers/fake-atlas.js';
import { GENE_IDS, geneRecordXml, UNKNOWN_GENE_TEXT } from '../helpers/fixtures.js';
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
  (await import('@/mcp-server/tools/definitions/get-gene.tool.js')).getGeneTool;
type Answer = ToolAnswer<Awaited<ReturnType<typeof load>>>;

const { ALB, CEACAM5, CYP3A4, EGFR, OR4F5, SLC30A8, TP53 } = GENE_IDS;
const PARTNER_FILE_URL = 'https://www.proteinatlas.org/download/tsv/interaction_consensus.tsv.zip';

const recordUrl = (ensemblId: string) => `https://www.proteinatlas.org/${ensemblId}.xml`;
const sendsRecord = (gene: Parameters<typeof geneRecordXml>[0]): Reply =>
  sends(geneRecordXml(gene), { headers: { 'content-type': 'application/xml' } });

/** The text's own words where a list is empty. */
const EMPTY = ['none', 'HPA reports none for this gene.'];

const bench = useTool(load);
const { atlas } = bench;

const only = ({ data }: Answer) => {
  const [gene, ...others] = data.genes;
  if (!gene || others.length > 0) throw new Error('The answer does not hold one gene.');
  return gene;
};

describe('a profile', () => {
  it('says what HPA knows of a gene in every resource', async () => {
    atlas.answerSearches(ATLAS_TABLE);
    const answer = await bench.call({ genes: ['SLC30A8'] });
    expect(answer.data).toEqual({
      genes: [
        {
          symbol: 'SLC30A8',
          ensembl_id: SLC30A8,
          uniprot: ['Q8IWU4'],
          inputs: ['SLC30A8'],
          description: 'Solute carrier family 30 member 8',
          synonyms: ['ZnT-8', 'ZNT8'],
          chromosome: '8',
          protein_classes: [
            'Biomarker genes',
            'Human disease related genes',
            'Predicted intracellular proteins',
            'Predicted membrane proteins',
            'Transporters',
          ],
          biological_processes: ['Antiport', 'Ion transport', 'Transport', 'Zinc transport'],
          molecular_functions: [],
          disease_involvement: ['Diabetes mellitus'],
          protein_evidence: 'Evidence at protein level',
          main_locations: ['Vesicles', 'Plasma membrane'],
          additional_locations: [],
          location_reliability: 'Supported',
          staining_reliability: 'Enhanced',
          antibody_ids: ['HPA065953', 'HPA076165'],
          clusters: [
            {
              resource: 'tissue',
              cluster: 'Cluster 8: Pancreas - Proteolysis',
              search: 'expressionclustertissue:8:Pancreas - Proteolysis',
            },
            {
              resource: 'brain',
              cluster: 'Cluster 37: Neurons - Mixed function',
              search: 'expressionclusterbrain:37:Neurons - Mixed function',
            },
            {
              resource: 'single_cell',
              cluster: 'Cluster 34: Pancreatic endocrine cells - Endocrine signaling',
              search:
                'expressionclustersinglecell:34:Pancreatic endocrine cells - Endocrine signaling',
            },
            {
              resource: 'cell_line',
              cluster: 'Cluster 65: Non-specific - Unknown function',
              search: 'expressionclustercellline:65:Non-specific - Unknown function',
            },
          ],
          classes: [
            {
              source: 'tissue_rna',
              class: 'Tissue enriched',
              distribution: 'Detected in some',
              score: 4,
              tau: 0.92,
              elevated: [{ name: 'pancreas', value: 49.4, unit: 'nTPM' }],
            },
            {
              source: 'cell_type_rna',
              class: 'Cell type enriched',
              distribution: 'Detected in many',
              score: 5,
              tau: 0.87,
              elevated: [{ name: 'Pancreatic islet cells', value: 684, unit: 'nCPM' }],
            },
            {
              source: 'brain_region_rna',
              class: 'Low region specificity',
              distribution: 'Detected in all',
              tau: 0.15,
            },
            {
              source: 'brain_cell_type_rna',
              class: 'Cell type enhanced',
              distribution: 'Detected in many',
              tau: 0.6,
              elevated: [
                { name: 'Specialized neurotransmitter neurons', value: 45.1, unit: 'nCPM' },
              ],
            },
            {
              source: 'brain_cell_type_rna',
              among_neurons: true,
              class: 'Low cell type specificity',
              distribution: 'Detected in many',
            },
            {
              source: 'immune_cell_rna',
              class: 'Not detected in immune cells',
              distribution: 'Not detected',
            },
            {
              source: 'cell_line_rna',
              class: 'Cancer enhanced',
              distribution: 'Detected in some',
              elevated: [
                { name: 'head and neck cancer', value: 18.5, unit: 'nTPM' },
                { name: 'Sarcoma', value: 16.7, unit: 'nTPM' },
              ],
            },
            {
              source: 'tissue_protein_ms',
              class: 'Not detected',
              distribution: 'Not detected',
            },
            {
              source: 'cell_type_protein_ms',
              class: 'Cell type enriched',
              distribution: 'Detected in single',
              score: 33092,
              tau: 1,
              elevated: [{ name: 'Pancreatic islets', value: 3309174.9, unit: 'intensity' }],
            },
            {
              source: 'cell_type_group_rna',
              class: 'Cell type enriched',
              distribution: 'Detected in many',
              score: 5,
              elevated: [{ name: 'Pancreatic islet cells', value: 684, unit: 'nCPM' }],
            },
            {
              source: 'immune_lineage_rna',
              class: 'Not detected',
              distribution: 'Not detected',
            },
            {
              source: 'cancer_rna',
              class: 'Group enriched',
              distribution: 'Detected in some',
              score: 28,
              // HPA's labels end in (TCGA) here and nowhere else.
              elevated: [
                { name: 'Breast Invasive Carcinoma', value: 24.5, unit: 'pTPM' },
                { name: 'Pancreatic Adenocarcinoma', value: 39.5, unit: 'pTPM' },
              ],
            },
          ],
          partner_count: 133,
          page_url: 'https://v26.proteinatlas.org/ENSG00000164756-SLC30A8',
        },
      ],
      deferred: [],
      sections_unavailable: [],
      candidates: [],
      not_found: [],
      release: RELEASE_LINE,
      credit: [
        HPA_CREDIT,
        'Includes GTEx v8, which is not the most current GTEx release: gtexportal.org.',
        'Single-cell data: Karlsson M et al., Sci Adv 2021, doi:10.1126/sciadv.abh2169. Built from public datasets including Tabula Sapiens; see its data policy.',
        'Brain regions: Sjöstedt E et al., Science 2020, doi:10.1126/science.aay5947.',
        'Immune cells: Uhlen M et al., Science 2019, doi:10.1126/science.aax9198.',
        'Cell lines: Jin H et al., Nat Commun 2023, doi:10.1038/s41467-023-41132-w. Includes DepMap data.',
        'Subcellular data: Thul PJ et al., Science 2017, doi:10.1126/science.aal3321.',
        'Cancer RNA and survival: Uhlen M et al., Science 2017, doi:10.1126/science.aan2507. Based on TCGA data.',
        'Protein classes include UniProt (CC BY 4.0), IUPHAR (CC BY-SA 4.0), TCDB (CC BY-SA 3.0), and TFClass data.',
      ].join(' '),
    });
    expect(atlas.requests).toHaveLength(1);
    expectSameSurfaces(answer);
  });

  it('has the level in blood, and a disease list without the protein classes in it', async () => {
    atlas.answerSearches(ATLAS_TABLE);
    const answer = await bench.call({ genes: ['EGFR', 'ALB'] });
    const [egfr, alb] = answer.data.genes;
    expect(egfr).toMatchObject({
      secretome_location: 'Secreted to blood',
      secretome_function: 'Receptor',
      blood_concentration: {
        immunoassay_amount: '4.74 µg/L',
        immunoassay_pg_per_l: 4740000,
        mass_spec_amount: '19 µg/L',
        mass_spec_pg_per_l: 19000000,
      },
      // HPA also lists Cancer-related genes and FDA approved drug targets, which are classes.
      disease_involvement: ['Disease variant', 'Proto-oncogene'],
      partner_count: 1540,
    });
    expect(egfr?.protein_classes).toContain('FDA approved drug targets');
    // Tells neuron types apart, and has no tau of its own.
    expect(egfr?.classes.find(({ among_neurons }) => among_neurons)).toEqual({
      source: 'brain_cell_type_rna',
      among_neurons: true,
      class: 'Cell type enhanced',
      distribution: 'Detected in many',
      elevated: [{ name: 'CGE derived Interneurons', value: 303.8, unit: 'nCPM' }],
    });
    // Sent as a number here, and as text above.
    expect(alb?.blood_concentration).toEqual({
      immunoassay_amount: '42.5 g/L',
      immunoassay_pg_per_l: 42500000000000,
    });
    expect(answer.text).toContain('**Blood, immunoassay:** 42.5 g/L · **In pg/L:** 42500000000000');
    expectSameSurfaces(answer);
  });

  it.each([
    ['1000000000000', '1 g/L'],
    ['999999999999', '999.999999999 mg/L'],
    ['3300000000', '3.3 mg/L'],
    ['1000000', '1 µg/L'],
    ['72000', '72 ng/L'],
    ['1100', '1.1 ng/L'],
    ['999', '999 pg/L'],
    ['0.7', '0.7 pg/L'],
  ])('gives %s pg/L in blood as %s', async (published, amount) => {
    const row = atlasRow('ALB', { 'Blood concentration - Conc. blood IM [pg/L]': published });
    atlas.answerSearches({ ...ATLAS_TABLE, rows: [row] });
    const answer = await bench.call({ genes: ['ALB'] });
    expect(only(answer).blood_concentration).toEqual({
      immunoassay_amount: amount,
      immunoassay_pg_per_l: Number(published),
    });
  });

  it('of a gene with almost nothing leaves out what HPA does not say', async () => {
    atlas.answerSearches(ATLAS_TABLE).on(recordUrl(OR4F5), sendsRecord('OR4F5'));
    const answer = await bench.call({
      genes: ['OR4F5'],
      sections: ['staining', 'subcellular', 'antibodies', 'isoforms', 'orthologs'],
    });
    const gene = only(answer);
    expect(gene).toMatchObject({
      uniprot: [],
      synonyms: [],
      protein_classes: ['Predicted membrane proteins'],
      biological_processes: [],
      protein_evidence: 'No human protein/transcript evidence',
      main_locations: [],
      antibody_ids: [],
      clusters: [],
      staining: {},
      subcellular: { locations: [] },
      antibodies: [],
      orthologs: [],
      isoforms: {
        transcripts: [
          { id: 'ENST00000641515', name: 'OR4F5-201', dataset: 'hpa', class: 'Not detected' },
          { id: 'ENST00000641515', name: 'OR4F5-201', dataset: 'gtex', class: 'Not detected' },
        ],
      },
    });
    for (const absent of [
      'secretome_location',
      'blood_concentration',
      'location_reliability',
      'staining_reliability',
      'partner_count',
    ]) {
      expect(gene).not.toHaveProperty(absent);
    }
    // An empty section was read: it is no failure.
    expect(answer.data.sections_unavailable).toEqual([]);
    expect(answer.text.split('HPA reports none for this gene.')).toHaveLength(5);
    expect(answer.data.credit).not.toContain('Subcellular data');
    expectSameSurfaces(answer, EMPTY);
  });

  it('keeps the classes of a source HPA leaves out of the answer away', async () => {
    const row = atlasRow('SLC30A8', { 'RNA cancer specificity': null });
    atlas.answerSearches({ ...ATLAS_TABLE, rows: [row] });
    const answer = await bench.call({ genes: ['SLC30A8'] });
    expect(only(answer).classes.map(({ source }) => source)).not.toContain('cancer_rna');
    expect(answer.data.credit).not.toContain('Based on TCGA data');
  });

  it('is complete but for a column HPA no longer sends, which the notice names', async () => {
    atlas.answerSearches({ ...ATLAS_TABLE, withoutHeaders: ['Chromosome'] });
    const answer = await bench.call({ genes: ['SLC30A8'] });
    expect(only(answer)).not.toHaveProperty('chromosome');
    expect(answer.data.notice).toBe(
      'The Human Protein Atlas no longer sends "Chromosome", so this answer lacks it.',
    );
    expectSameSurfaces(answer);
  });
});

describe('sections', () => {
  it('of antibodies stand beside names that lead to no single gene', async () => {
    atlas.answerSearches(ATLAS_TABLE).on(recordUrl(SLC30A8), sendsRecord('SLC30A8'));
    const answer = await bench.call({
      genes: ['Q8IWU4', 'p21', 'XIST'],
      sections: ['antibodies'],
    });
    expect(only(answer)).toMatchObject({
      symbol: 'SLC30A8',
      inputs: ['Q8IWU4'],
      antibodies: [
        {
          antibody_id: 'HPA065953',
          clonality: 'pAb',
          first_release: '23.0',
          validation: [
            { assay: 'immunofluorescence', verdict: 'supported' },
            {
              assay: 'protein_array',
              verdict: 'supported',
              basis:
                'Pass with single peak corresponding to interaction only with its own antigen.',
            },
          ],
          cell_lines: [
            { name: 'EFO-21', locations: ['plasma membrane'] },
            { name: 'HEL', locations: [] },
            { name: 'U2OS', locations: ['vesicles'] },
          ],
          also_targets: [],
        },
        { antibody_id: 'HPA076165', rrid: 'AB_2732304', first_release: '18.0' },
      ],
    });
    expect(only(answer).antibodies?.[0]).not.toHaveProperty('rrid');
    expect(only(answer)).not.toHaveProperty('staining');
    expect(answer.data.candidates).toMatchObject([
      {
        input: 'p21',
        matched_by: 'synonym',
        matches: [{ symbol: 'CDKN1A' }, { symbol: 'NSG1' }, { symbol: 'TCEAL1' }],
      },
    ]);
    expect(answer.data.not_found).toMatchObject([{ input: 'XIST' }]);
    expect(answer.data.notice).toBe(
      '"p21" names 3 genes; pass one of the Ensembl IDs in candidates. HPA holds protein-coding genes only and lists none under "XIST". Pass the gene symbol if you know it. To search gene names and descriptions, use hpa_search_genes with query.',
    );
    expectSameSurfaces(answer, EMPTY);
  });

  it('are all read from one record and the partner file', async () => {
    await bench.readFiles('interaction_consensus');
    atlas.answerSearches(ATLAS_TABLE).on(recordUrl(EGFR), sendsRecord('EGFR'));
    const answer = await bench.call({
      genes: ['EGFR'],
      sections: ['staining', 'subcellular', 'antibodies', 'isoforms', 'orthologs', 'interactions'],
    });
    const gene = only(answer);
    expect(gene.staining).toEqual({
      summary:
        'Membranous and cytoplasmic expression in several tissues, most abundant in placenta.',
      reliability: 'enhanced',
      reliability_basis:
        'Medium consistency between antibody staining and RNA expression data. At least one protein variant secreted, tissue location of RNA and protein might differ and correlation is complex.',
      // The antibody HPA chose for the pictures of normal tissue.
      cancer_summary_antibody_id: 'HPA018530',
      cancer_summary:
        'Most cancer tissues showed weak to moderate cytoplasmic immunoreactivity. Gliomas displayed moderate to strong positivity. A majority of cases in lymphomas, breast, prostate and ovarian cancers were negative.',
    });
    expect(gene.subcellular?.locations).toHaveLength(8);
    expect(gene.subcellular?.locations).toContainEqual({
      name: 'golgi apparatus',
      role: 'main',
      go_id: 'GO:0005794',
    });
    expect(gene.antibodies?.[0]).toMatchObject({
      antibody_id: 'CAB000035',
      clonality: 'mAb',
      validation: expect.arrayContaining([
        {
          assay: 'staining',
          verdict: 'enhanced',
          basis:
            'Medium consistency between antibody staining and RNA expression data. Partly consistent with extensive gene/protein characterization data.',
        },
        {
          assay: 'western_blot',
          verdict: 'supported',
          basis: 'Band of predicted size in kDa (+/-20%) with additional bands present.',
        },
      ]),
    });
    expect(gene.isoforms?.transcripts).toHaveLength(13);
    expect(gene.isoforms?.transcripts).toContainEqual({
      id: 'ENST00000450046',
      name: 'EGFR-205',
      dataset: 'gtex',
      class: 'Tissue enriched',
    });
    expect(gene.orthologs).toEqual([
      { species: 'macaque', ensembl_id: 'ENSMFAG00000034444', identity_percent: 99.3, rank: 1 },
      { species: 'mouse', ensembl_id: 'ENSMUSG00000020122', identity_percent: 90.4, rank: 1 },
      { species: 'rat', ensembl_id: 'ENSRNOG00000004332', identity_percent: 90.4, rank: 1 },
      { species: 'pig', ensembl_id: 'ENSSSCG00000022126', identity_percent: 84.4, rank: 1 },
    ]);
    // The file has one of the pairs in both orders.
    expect(gene.interactions).toEqual({
      partners: [
        {
          symbol: 'SEL1L',
          ensembl_id: 'ENSG00000071537',
          datasets: ['intact', 'biogrid', 'rosettafold2ppi'],
        },
        { symbol: 'FGR', ensembl_id: 'ENSG00000000938', datasets: ['intact', 'biogrid'] },
      ],
      total: 2,
    });
    expect(answer.data.credit).toContain('Partners come from IntAct, BioGRID (MIT)');
    expect(answer.data.notice).toBeUndefined();
    expect(atlas.urls).toHaveLength(2);
    expectSameSurfaces(answer, EMPTY);
  });

  it('of partners are empty for a gene without one, and credit nobody', async () => {
    await bench.readFiles('interaction_consensus');
    atlas.answerSearches(ATLAS_TABLE);
    const answer = await bench.call({ genes: ['ALB'], sections: ['interactions'] });
    expect(only(answer).interactions).toEqual({ partners: [], total: 0 });
    expect(only(answer).partner_count).toBe(59);
    expect(answer.data.credit).not.toContain('Partners come from');
    // Partners need no record.
    expect(atlas.urls).toHaveLength(1);
    expectSameSurfaces(answer, EMPTY);
  });

  it('are read for the first five genes, and the rest are deferred', async () => {
    await bench.readFiles('interaction_consensus');
    atlas.answerSearches(ATLAS_TABLE);
    const answer = await bench.call({
      genes: ['ALB', 'CEACAM5', 'CYP3A4', 'OR4F5', 'SLC30A8', 'EGFR'],
      sections: ['interactions'],
    });
    expect(answer.data.genes).toHaveLength(6);
    expect(answer.data.genes.map(({ interactions }) => interactions?.total)).toEqual([
      0,
      0,
      0,
      0,
      0,
      undefined,
    ]);
    expect(answer.data.deferred).toEqual([EGFR]);
    expect(answer.data.notice).toBe(
      'Sections are read for at most 5 genes per call. Repeat the call with the Ensembl IDs in deferred for the rest.',
    );
    expectSameSurfaces(answer, EMPTY);

    // Without sections nothing is deferred.
    const profiles = await bench.call({
      genes: ['ALB', 'CEACAM5', 'CYP3A4', 'OR4F5', 'SLC30A8', 'EGFR'],
    });
    expect(profiles.data.deferred).toEqual([]);
    expect(profiles.data.notice).toBeUndefined();
  });
});

describe('a section that fails', () => {
  const both = { genes: ['SLC30A8', 'EGFR'], sections: ['staining', 'antibodies'] as const };

  it('is listed with its gene and reason, and the rest is whole', async () => {
    atlas
      .answerSearches(ATLAS_TABLE)
      .on(recordUrl(SLC30A8), sendsRecord('SLC30A8'))
      .on(recordUrl(EGFR), fails(503));
    const answer = await bench.call({ ...both, sections: [...both.sections] });
    expect(answer.data.genes[0]?.staining?.reliability).toBe('enhanced');
    expect(answer.data.genes[1]).toMatchObject({ symbol: 'EGFR', partner_count: 1540 });
    expect(answer.data.genes[1]).not.toHaveProperty('staining');
    expect(answer.data.sections_unavailable).toEqual([
      { ensembl_id: EGFR, section: 'staining', reason: 'upstream_unavailable' },
      { ensembl_id: EGFR, section: 'antibodies', reason: 'upstream_unavailable' },
    ]);
    expect(answer.data.notice).toBe(
      'This answer lacks staining and antibodies for EGFR, which could not be read. Ask again in a minute with the same sections.',
    );
    expectSameSurfaces(answer, EMPTY);
  });

  it('for several genes alike is one sentence', async () => {
    atlas
      .answerSearches(ATLAS_TABLE)
      .on(recordUrl(SLC30A8), fails(503))
      .on(recordUrl(EGFR), fails(503));
    const { data } = await bench.call({ ...both, sections: ['orthologs'] });
    expect(data.sections_unavailable).toHaveLength(2);
    expect(data.notice).toBe(
      'This answer lacks orthologs for SLC30A8 and EGFR, which could not be read. Ask again in a minute with the same sections.',
    );
  });

  it('because HPA has no record of the gene is not one to ask for again', async () => {
    atlas
      .answerSearches(ATLAS_TABLE)
      .on(recordUrl(EGFR), sends(UNKNOWN_GENE_TEXT, { status: 404 }));
    const { data } = await bench.call({ genes: ['EGFR'], sections: ['subcellular'] });
    expect(data.sections_unavailable).toEqual([
      { ensembl_id: EGFR, section: 'subcellular', reason: 'gene_not_found' },
    ]);
    expect(data.notice).toBe(
      'This answer lacks subcellular for EGFR, and asking again gives the same: see reason.',
    );
  });

  it('while its file is downloading gives the seconds to wait', async () => {
    atlas
      .answerSearches(ATLAS_TABLE)
      .on(recordUrl(SLC30A8), sendsRecord('SLC30A8'))
      .on(PARTNER_FILE_URL, hangs);
    const answer = await bench.call({
      genes: ['SLC30A8'],
      sections: ['isoforms', 'interactions'],
    });
    expect(only(answer).isoforms?.transcripts).toHaveLength(14);
    expect(answer.data.sections_unavailable).toEqual([
      { ensembl_id: SLC30A8, section: 'interactions', reason: 'data_loading', retry_after: 10 },
    ]);
    expect(answer.data.notice).toBe(
      'This answer lacks interactions for SLC30A8, which could not be read. Ask again in 10 seconds with the same sections.',
    );
    expectSameSurfaces(answer, EMPTY);
  });

  it('to come in the time of the call leaves the records that did', async () => {
    atlas
      .answerSearches(ATLAS_TABLE)
      .on(recordUrl(SLC30A8), sendsRecord('SLC30A8'))
      .on(recordUrl(EGFR), hangs);
    const { data } = await bench.call({ ...both, sections: ['staining'] });
    expect(data.genes[0]?.staining?.reliability).toBe('enhanced');
    expect(data.sections_unavailable).toEqual([
      { ensembl_id: EGFR, section: 'staining', reason: 'deadline_exceeded' },
    ]);
  });

  it('for a gene HPA no longer returns is not listed twice', async () => {
    atlas
      .answerSearches({ ...ATLAS_TABLE, withoutGenes: [EGFR] })
      .on(recordUrl(SLC30A8), sendsRecord('SLC30A8'))
      .on(recordUrl(EGFR), sends(UNKNOWN_GENE_TEXT, { status: 404 }));
    const answer = await bench.call({ ...both, sections: ['staining'] });
    expect(answer.data.genes.map(({ symbol }) => symbol)).toEqual(['SLC30A8']);
    expect(answer.data.not_found).toEqual([{ input: 'EGFR', nearest: [] }]);
    expect(answer.data.sections_unavailable).toEqual([]);
    expect(answer.data.notice).toContain('lists none under "EGFR"');
    expectSameSurfaces(answer, EMPTY);
  });
});

describe('a failure of the whole call', () => {
  it.each([
    [
      'an outage',
      fails(503),
      JsonRpcErrorCode.ServiceUnavailable,
      'upstream_unavailable',
      'Wait a minute and repeat this same call. If it fails again, tell the user that the Human Protein Atlas is not answering.',
    ],
    [
      'too many requests',
      fails(429, { 'retry-after': '30' }),
      JsonRpcErrorCode.RateLimited,
      'upstream_busy',
      'Wait the seconds in retryAfter, then repeat this same call, with fewer genes or sections if it happens again.',
    ],
    [
      'no answer',
      hangs,
      JsonRpcErrorCode.Timeout,
      'deadline_exceeded',
      'Repeat this same call. Parts already read are kept, so it continues from there; ask for fewer genes or sections if it happens again.',
    ],
    [
      'a refused search',
      fails(400),
      JsonRpcErrorCode.SerializationError,
      'upstream_changed',
      'Tell the user to check for a newer version of this server. hpa_list_reference with topic data_status shows the release in use.',
    ],
  ])('from %s leaves no section either', async (_, reply, code, reason, recovery) => {
    atlas.on(SEARCH_URL, reply).on(recordUrl(SLC30A8), sendsRecord('SLC30A8'));
    const failure = await bench.fail({ genes: ['SLC30A8'], sections: ['orthologs'] });
    expect(failure).toMatchObject({ code, reason, recovery });
    expect(failure.text).toContain(recovery);
  });

  it('is the cancellation when the caller leaves', async () => {
    atlas.answerSearches(ATLAS_TABLE).on(recordUrl(SLC30A8), hangs);
    const caller = new AbortController();
    const call = bench.start(
      { genes: ['SLC30A8'], sections: ['orthologs'] },
      { signal: caller.signal },
    );
    await until(() => atlas.requests.length > 0);
    caller.abort(new Error('The user pressed stop.'));
    expect(await settle(call)).toMatchObject({
      code: JsonRpcErrorCode.RequestCancelled,
      message: 'The user pressed stop.',
    });
  });
});

describe('the input', () => {
  it('takes 20 genes in one request and defers the 21st', async () => {
    const ids = [...BUNDLED_SNAPSHOT.genes.keys()].slice(0, 20);
    atlas.answerSearches({ ...ATLAS_TABLE, rows: copiesOf('CYP3A4', [...ids, ALB]) });
    const answer = await bench.call({ genes: ids });
    expect(answer.data.genes.map(({ ensembl_id }) => ensembl_id)).toEqual(ids);
    expect(answer.data.deferred).toEqual([]);
    expect(atlas.requests).toHaveLength(1);
    expectSameSurfaces(answer, EMPTY);

    const over = await bench.call({ genes: [...ids, 'ALB'] });
    expect(over.data.genes.map(({ ensembl_id }) => ensembl_id)).toEqual(ids);
    expect(over.data.deferred).toEqual([ALB]);
  });

  it('counts two names of one gene as one', async () => {
    atlas.answerSearches(ATLAS_TABLE);
    const answer = await bench.call({ genes: ['znt-8', 'SLC30A8', 'Q8IWU4', 'slc30a8'] });
    expect(only(answer).inputs).toEqual(['znt-8', 'SLC30A8', 'Q8IWU4', 'slc30a8']);
    expectSameSurfaces(answer);
  });

  it('reads a pasted list and sections in any spelling', async () => {
    await bench.readFiles('interaction_consensus');
    atlas.answerSearches(ATLAS_TABLE);
    const { data } = await bench.call({
      genes: 'EGFR,\n ALB\n' as never,
      sections: 'Interactions, ' as never,
    });
    expect(data.genes.map(({ interactions }) => interactions?.total)).toEqual([2, 0]);
  });

  it('refuses a section that does not exist, and names the ones that do', async () => {
    const failure = await bench.fail({ genes: ['ALB'], sections: ['pictures'] });
    expect(failure.code).toBe(JsonRpcErrorCode.InvalidParams);
    expect(failure.message).toContain('orthologs');
  });

  it('without a gene HPA holds is an answer with no rows', async () => {
    const answer = await bench.call({ genes: ['XIST', 'p21'], sections: ['staining'] });
    expect(answer.data).toMatchObject({ genes: [], deferred: [], sections_unavailable: [] });
    expect(answer.data.candidates).toHaveLength(1);
    expect(answer.data.credit).toBe(HPA_CREDIT);
    expect(atlas.requests).toEqual([]);
    expectSameSurfaces(answer);
  });
});

it('is read again, records too, when HPA moves to another release during the call', async () => {
  atlas
    .on(
      SEARCH_URL,
      finds(ATLAS_TABLE),
      finds({
        columns: TEST_SNAPSHOT.columns,
        rows: [atlasRow('SLC30A8', { 'Subcellular main location': ['Vesicles'] })],
      }),
    )
    .on(recordUrl(SLC30A8), sendsRecord('SLC30A8'));
  bench.publish({ version: '27.0', date: '2027-05-05' });
  const answer = answered(
    await finishOnNewRelease(
      atlas,
      '27.0',
      bench.start({ genes: ['SLC30A8', 'XIST'], sections: ['orthologs'] }),
    ),
  ) as Answer;
  expect(only(answer).main_locations).toEqual(['Vesicles']);
  expect(only(answer).page_url).toBe('https://v27.proteinatlas.org/ENSG00000164756-SLC30A8');
  expect(answer.data.release).toBe('27.0, 2027-05-05');
  expect(atlas.urls.filter((url) => url === recordUrl(SLC30A8))).toHaveLength(2);
  const { notice = '' } = answer.data;
  expect(notice).toContain('moved to release 27.0 during this call');
  expect(notice.split('lists none under "XIST"')).toHaveLength(2);
  expect(answer.text.split('**Notice:**')).toHaveLength(2);
  expect(answer.text.split('**Credit:**')).toHaveLength(2);
  expectSameSurfaces(answer);
});

describe('what a section holds', () => {
  const geneOf = (id: string) => {
    const gene = TEST_SNAPSHOT.genes.get(id);
    if (!gene) throw new Error(`The snapshot has no ${id}.`);
    return gene;
  };

  it('names the other genes an antibody detects by a name that leads to each', () => {
    const shared = ['HPA065953'];
    // Two genes with one symbol are named by their Ensembl IDs.
    const genes = new Map(TEST_SNAPSHOT.genes)
      .set(ALB, { ...geneOf(ALB), antibodies: shared })
      .set(CEACAM5, { ...geneOf(CEACAM5), symbol: 'TWIN', antibodies: shared })
      .set(CYP3A4, { ...geneOf(CYP3A4), symbol: 'TWIN' });
    const record = parseGeneRecord(geneRecordXml('SLC30A8'), (name) => name);
    const snapshot = { ...TEST_SNAPSHOT, genes };
    const { antibodies } = describeRecord(snapshot, geneOf(SLC30A8), record, ['antibodies']);
    expect(antibodies?.map(({ also_targets }) => also_targets)).toEqual([['ALB', CEACAM5], []]);
  });

  it('orders partners by the number of datasets, then by symbol or ID, and pages cleanly', () => {
    const raw = [
      { ensemblId: TP53, datasets: ['intact', 'biogrid'] },
      { ensemblId: 'ENSG00000999999', datasets: ['intact', 'biogrid'] },
      { ensemblId: ALB, datasets: ['intact', 'biogrid'] },
      { ensemblId: SLC30A8, datasets: ['intact', 'biogrid', 'bioplex'] },
    ] as const;
    const { partners, total } = describePartners(TEST_SNAPSHOT, raw);
    expect(total).toBe(4);
    expect(partners.map(({ ensembl_id, symbol }) => symbol ?? ensembl_id)).toEqual([
      'SLC30A8',
      'ALB',
      'ENSG00000999999',
      'TP53',
    ]);
    expect(partners[2]).not.toHaveProperty('symbol');

    const page1 = describePartners(TEST_SNAPSHOT, raw, { limit: 2, offset: 0 });
    expect(page1).toEqual({
      partners: partners.slice(0, 2),
      total: 4,
      next_offset: 2,
    });
    const page2 = describePartners(TEST_SNAPSHOT, raw, { limit: 2, offset: 2 });
    expect(page2).toEqual({
      partners: partners.slice(2, 4),
      total: 4,
    });
    expect(page2).not.toHaveProperty('next_offset');

    const pastEnd = describePartners(TEST_SNAPSHOT, raw, { limit: 2, offset: 4 });
    expect(pastEnd).toEqual({ partners: [], total: 4 });
    expect(pastEnd).not.toHaveProperty('next_offset');
  });
});

// ── Expression cluster searches (#15) ───────────────────────────────────

describe('expression cluster searches', () => {
  const clusterSpecs = [
    { resource: 'tissue', column: 'ectissue', field: 'expressionclustertissue' },
    { resource: 'brain', column: 'ecbrain', field: 'expressionclusterbrain' },
    { resource: 'single_cell', column: 'ecsinglecell', field: 'expressionclustersinglecell' },
    { resource: 'blood', column: 'ecblood', field: 'expressionclusterblood' },
    { resource: 'cell_line', column: 'eccellline', field: 'expressionclustercellline' },
  ] as const;

  const headerOf = (column: string): string => {
    const header = BUNDLED_SNAPSHOT.columns.get(column)?.[0];
    if (!header) throw new Error(`Missing header for ${column}.`);
    return header;
  };

  const searchRow = (ensemblId: string, cells: ReadonlyMap<string, string>): SearchRow => ({
    ensemblId,
    get: (column) => cells.get(column) ?? null,
    has: (column) => cells.has(column),
    read: () => null,
  });

  it('emits search for all 366 release 26.0 clusters and each passes parseAdvancedQuery', () => {
    const gene = BUNDLED_SNAPSHOT.genes.get(SLC30A8);
    if (!gene) throw new Error('Missing SLC30A8 in bundled snapshot.');
    const resolved = { gene, inputs: ['SLC30A8'] };
    const scope = { release: BUNDLED_SNAPSHOT.release, snapshot: BUNDLED_SNAPSHOT };

    let totalClusters = 0;
    const emitted: string[] = [];
    for (const { column, field, resource } of clusterSpecs) {
      const values = BUNDLED_SNAPSHOT.fields.get(field)?.slots[0]?.values ?? [];
      expect(values.length).toBeGreaterThan(0);
      for (const value of values) {
        const colon = value.indexOf(':');
        expect(colon).toBeGreaterThan(0);
        const clusterText = `Cluster ${value.slice(0, colon)}: ${value.slice(colon + 1)}`;
        const row = searchRow(SLC30A8, new Map([[column, clusterText]]));
        const profile = describeProfile(scope, resolved, row);
        expect(profile.clusters).toEqual([
          { resource, cluster: clusterText, search: `${field}:${value}` },
        ]);
        const search = profile.clusters[0]?.search;
        if (!search) throw new Error(`Missing search for ${field}:${value}.`);
        const parsed = parseAdvancedQuery(BUNDLED_SNAPSHOT, search);
        expect(parsed.unchecked).toEqual([]);
        expect(parsed.clauses).toHaveLength(1);
        expect(parsed.clauses[0]?.text).toBe(search);
        emitted.push(search);
        totalClusters += 1;
      }
    }
    expect(totalClusters).toBe(366);
    expect(emitted).toContain('expressionclustercellline:35:RS4;11 - Unknown function');
  });

  it('renders RS4;11 cluster search with a semicolon across both surfaces', async () => {
    const row = atlasRow('SLC30A8', {
      [headerOf('eccellline')]: 'Cluster 35: RS4;11 - Unknown function',
    });
    atlas.answerSearches({ ...ATLAS_TABLE, rows: [row] });
    const answer = await bench.call({ genes: ['SLC30A8'] });
    expect(only(answer).clusters).toContainEqual({
      resource: 'cell_line',
      cluster: 'Cluster 35: RS4;11 - Unknown function',
      search: 'expressionclustercellline:35:RS4;11 - Unknown function',
    });
    expect(answer.text).toContain('| Resource | Cluster | Search |');
    expectSameSurfaces(answer);
  });

  it('omits search when the snapshot lacks cluster fields', () => {
    const gene = TEST_SNAPSHOT.genes.get(SLC30A8);
    if (!gene) throw new Error('Missing SLC30A8 in test snapshot.');
    const row = searchRow(
      SLC30A8,
      new Map([
        ['ectissue', 'Cluster 8: Pancreas - Proteolysis'],
        ['eccellline', 'Cluster 35: RS4;11 - Unknown function'],
      ]),
    );
    const profile = describeProfile(
      { release: TEST_SNAPSHOT.release, snapshot: TEST_SNAPSHOT },
      { gene, inputs: ['SLC30A8'] },
      row,
    );
    expect(profile.clusters).toEqual([
      { resource: 'tissue', cluster: 'Cluster 8: Pancreas - Proteolysis' },
      { resource: 'cell_line', cluster: 'Cluster 35: RS4;11 - Unknown function' },
    ]);
    for (const entry of profile.clusters) expect(entry).not.toHaveProperty('search');
  });

  it('omits search and drops the Search column when cluster text is unrecognized or unlisted', async () => {
    const row = atlasRow('SLC30A8', {
      [headerOf('ectissue')]: 'Group 8: Pancreas - Proteolysis',
      [headerOf('ecbrain')]: 'Cluster 999: Not in HPA',
      [headerOf('ecsinglecell')]: null,
      [headerOf('ecblood')]: null,
      [headerOf('eccellline')]: null,
    });
    atlas.answerSearches({ ...ATLAS_TABLE, rows: [row] });
    const answer = await bench.call({ genes: ['SLC30A8'] });
    expect(only(answer).clusters).toEqual([
      { resource: 'tissue', cluster: 'Group 8: Pancreas - Proteolysis' },
      { resource: 'brain', cluster: 'Cluster 999: Not in HPA' },
    ]);
    expect(answer.text).toContain('| Resource | Cluster |');
    expect(answer.text).not.toContain('| Search |');
    expectSameSurfaces(answer);
  });

  it('keeps Search column when some clusters match and others do not', async () => {
    const row = atlasRow('SLC30A8', {
      [headerOf('ectissue')]: 'Cluster 8: Pancreas - Proteolysis',
      [headerOf('ecbrain')]: 'Cluster 999: Not in HPA',
      [headerOf('ecsinglecell')]: null,
      [headerOf('ecblood')]: null,
      [headerOf('eccellline')]: null,
    });
    atlas.answerSearches({ ...ATLAS_TABLE, rows: [row] });
    const answer = await bench.call({ genes: ['SLC30A8'] });
    expect(only(answer).clusters).toEqual([
      {
        resource: 'tissue',
        cluster: 'Cluster 8: Pancreas - Proteolysis',
        search: 'expressionclustertissue:8:Pancreas - Proteolysis',
      },
      { resource: 'brain', cluster: 'Cluster 999: Not in HPA' },
    ]);
    expect(answer.text).toContain('| Resource | Cluster | Search |');
    expectSameSurfaces(answer);
  });
});

// ── Interaction partner paging (#16) ────────────────────────────────────

describe('interaction partner paging', () => {
  const pool = [...BUNDLED_SNAPSHOT.genes.keys()].filter(
    (id) => id !== EGFR && id !== SLC30A8 && id !== ALB && id !== CYP3A4,
  );

  const partnersTsv = (entries: readonly (readonly [string, string, string])[]): string =>
    [
      'ensembl_gene_id_1\tensembl_gene_id_2\tdatasets',
      ...entries.map(([a, b, datasets]) => `${a}\t${b}\t${datasets}`),
    ].join('\n') + '\n';

  const buildPartnerEntries = (
    geneId: string,
    partnerIds: readonly string[],
  ): readonly (readonly [string, string, string])[] =>
    partnerIds.map((partnerId, index) => [
      geneId,
      partnerId,
      index < 5
        ? 'intact_biogrid_bioplex_opencell'
        : index < 15
          ? 'intact_biogrid_bioplex'
          : 'intact_biogrid',
    ]);

  it('caps consensus partners at 25 by default, emits the cut notice, and pages in order', async () => {
    const thirty = pool.slice(0, 30);
    await bench.readFiles([
      'interaction_consensus',
      partnersTsv(buildPartnerEntries(EGFR, thirty)),
    ]);
    atlas.answerSearches(ATLAS_TABLE);

    const page1 = await bench.call({ genes: ['EGFR'], sections: ['interactions'] });
    const gene1 = only(page1);
    expect(gene1.partner_count).toBe(1540);
    expect(gene1.interactions?.partners).toHaveLength(25);
    expect(gene1.interactions?.total).toBe(30);
    expect(gene1.interactions?.next_offset).toBe(25);
    expect(page1.data.notice).toBe(
      `More consensus partners remain for EGFR (30 total). Pass partner_offset 25 to continue, or pass interaction:${EGFR} as advanced_query to hpa_search_genes.`,
    );
    expect(page1.text).toContain('**Partners in the consensus set:** 30 · **Next offset:** 25');
    expectSameSurfaces(page1, EMPTY);

    const page2 = await bench.call({
      genes: ['EGFR'],
      sections: ['interactions'],
      partner_offset: 25,
    });
    const gene2 = only(page2);
    expect(gene2.interactions?.partners).toHaveLength(5);
    expect(gene2.interactions?.total).toBe(30);
    expect(gene2.interactions).not.toHaveProperty('next_offset');
    expect(page2.data.notice).toBeUndefined();
    expectSameSurfaces(page2, EMPTY);

    // Every partner across both pages matches the full sorted order without duplicates or gaps.
    const combined = [
      ...(gene1.interactions?.partners ?? []),
      ...(gene2.interactions?.partners ?? []),
    ];
    expect(combined).toHaveLength(30);
    expect(new Set(combined.map(({ ensembl_id }) => ensembl_id)).size).toBe(30);
    expect(combined.slice(0, 5).every(({ datasets }) => datasets.length === 4)).toBe(true);
    expect(combined.slice(5, 15).every(({ datasets }) => datasets.length === 3)).toBe(true);
    expect(combined.slice(15).every(({ datasets }) => datasets.length === 2)).toBe(true);
  });

  it('pages multiple genes together: shorter genes end while longer genes continue, and names past-end offset', async () => {
    const thirty = pool.slice(0, 30);
    const two = pool.slice(30, 32);
    await bench.readFiles([
      'interaction_consensus',
      partnersTsv([...buildPartnerEntries(EGFR, thirty), ...buildPartnerEntries(SLC30A8, two)]),
    ]);
    atlas.answerSearches(ATLAS_TABLE);

    // Page 1 (limit 10): SLC30A8 finishes (2), EGFR continues (10 of 30), ALB has 0.
    const page1 = await bench.call({
      genes: ['SLC30A8', 'EGFR', 'ALB'],
      sections: ['interactions'],
      partner_limit: 10,
    });
    const [slc1, egfr1, alb1] = page1.data.genes;
    expect(slc1?.interactions?.partners).toHaveLength(2);
    expect(slc1?.interactions?.total).toBe(2);
    expect(slc1?.interactions).not.toHaveProperty('next_offset');
    expect(egfr1?.interactions?.partners).toHaveLength(10);
    expect(egfr1?.interactions?.total).toBe(30);
    expect(egfr1?.interactions?.next_offset).toBe(10);
    expect(alb1?.interactions).toEqual({ partners: [], total: 0 });
    expect(page1.data.notice).toBe(
      `More consensus partners remain for EGFR (30 total). Pass partner_offset 10 to continue, or pass interaction:${EGFR} as advanced_query to hpa_search_genes.`,
    );
    expectSameSurfaces(page1, EMPTY);

    // Page 2 (offset 10): SLC30A8 is ended (partners: [], full total), EGFR continues, no past-end notice.
    const page2 = await bench.call({
      genes: ['SLC30A8', 'EGFR', 'ALB'],
      sections: ['interactions'],
      partner_limit: 10,
      partner_offset: 10,
    });
    const [slc2, egfr2, alb2] = page2.data.genes;
    expect(slc2?.interactions).toEqual({ partners: [], total: 2 });
    expect(egfr2?.interactions?.partners).toHaveLength(10);
    expect(egfr2?.interactions?.total).toBe(30);
    expect(egfr2?.interactions?.next_offset).toBe(20);
    expect(alb2?.interactions).toEqual({ partners: [], total: 0 });
    expect(page2.data.notice).not.toContain('past the end');
    expectSameSurfaces(page2, EMPTY);

    // Offset past all genes' totals emits a past-end notice naming partner_offset.
    const pastEnd = await bench.call({
      genes: ['SLC30A8', 'EGFR', 'ALB'],
      sections: ['interactions'],
      partner_limit: 10,
      partner_offset: 30,
    });
    expect(pastEnd.data.genes.map(({ interactions }) => interactions)).toEqual([
      { partners: [], total: 2 },
      { partners: [], total: 30 },
      { partners: [], total: 0 },
    ]);
    expect(pastEnd.data.notice).toBe('partner_offset 30 is past the end: the total is 30.');
    expectSameSurfaces(pastEnd, EMPTY);
  });

  it('names every cut gene in the notice when multiple genes are truncated', async () => {
    const thirty = pool.slice(0, 30);
    const twelve = pool.slice(30, 42);
    await bench.readFiles([
      'interaction_consensus',
      partnersTsv([...buildPartnerEntries(EGFR, thirty), ...buildPartnerEntries(SLC30A8, twelve)]),
    ]);
    atlas.answerSearches(ATLAS_TABLE);

    const answer = await bench.call({
      genes: ['EGFR', 'SLC30A8'],
      sections: ['interactions'],
      partner_limit: 10,
    });
    expect(answer.data.notice).toBe(
      `More consensus partners remain for EGFR (30 total, interaction:${EGFR}) and SLC30A8 (12 total, interaction:${SLC30A8}). Pass partner_offset 10 to continue, or pass an interaction clause above as advanced_query to hpa_search_genes.`,
    );
    expectSameSurfaces(answer, EMPTY);
  });

  it('emits no past-end notice when every gene has zero consensus partners', async () => {
    await bench.readFiles('interaction_consensus');
    atlas.answerSearches(ATLAS_TABLE);
    const answer = await bench.call({
      genes: ['ALB'],
      sections: ['interactions'],
      partner_offset: 10,
    });
    expect(only(answer).interactions).toEqual({ partners: [], total: 0 });
    expect(answer.data.notice).toBeUndefined();
    expectSameSurfaces(answer, EMPTY);
  });

  it('clamps partner_limit above 1,000 with a partner_limit notice when clamping is on', async () => {
    await bench.readFiles('interaction_consensus');
    atlas.answerSearches(ATLAS_TABLE);
    const answer = await bench.call({
      genes: ['EGFR'],
      sections: ['interactions'],
      partner_limit: 1500,
    });
    expect(only(answer).interactions).toMatchObject({ total: 2 });
    expect(answer.data.notice).toBe(
      'partner_limit was 1,500; this tool returns at most 1,000 partners per gene per call. If the answer has a next_offset, pass it as partner_offset to continue.',
    );
    expectSameSurfaces(answer, EMPTY);
  });

  it('emits an ignored-parameter notice when sections omits interactions', async () => {
    atlas.answerSearches(ATLAS_TABLE);

    const limitOnly = await bench.call({ genes: ['SLC30A8'], partner_limit: 10 });
    expect(limitOnly.data.notice).toBe(
      'partner_limit needs interactions in sections, so it was not applied.',
    );
    expectSameSurfaces(limitOnly, EMPTY);

    const offsetOnly = await bench.call({ genes: ['SLC30A8'], partner_offset: 5 });
    expect(offsetOnly.data.notice).toBe(
      'partner_offset needs interactions in sections, so it was not applied.',
    );
    expectSameSurfaces(offsetOnly, EMPTY);

    const both = await bench.call({
      genes: ['SLC30A8'],
      partner_limit: 2000,
      partner_offset: 5,
    });
    expect(both.data.notice).toBe(
      'partner_limit and partner_offset need interactions in sections, so they were not applied.',
    );
    expectSameSurfaces(both, EMPTY);
  });

  it('refuses invalid partner_limit and partner_offset values', async () => {
    const zeroLimit = await bench.fail({
      genes: ['EGFR'],
      sections: ['interactions'],
      partner_limit: 0,
    });
    expect(zeroLimit.code).toBe(JsonRpcErrorCode.InvalidParams);

    const negOffset = await bench.fail({
      genes: ['EGFR'],
      sections: ['interactions'],
      partner_offset: -1,
    });
    expect(negOffset.code).toBe(JsonRpcErrorCode.InvalidParams);
  });
});

// ── Gene caps (#7) ──────────────────────────────────────────────────────

describe('over-cap gene lists', () => {
  const pool = [...BUNDLED_SNAPSHOT.genes.keys()].filter(
    (id) => id !== SLC30A8 && id !== ALB && id !== EGFR,
  );

  it('reads 20 profiles and defers genes 21–25 with Markdown label Deferred, keeping unresolved inputs', async () => {
    const ids = pool.slice(0, 25);
    atlas.answerSearches({ ...ATLAS_TABLE, rows: copiesOf('CYP3A4', ids) });

    const answer = await bench.call({ genes: ['p21', 'XIST', ...ids] });
    expect(answer.data.genes.map(({ ensembl_id }) => ensembl_id)).toEqual(ids.slice(0, 20));
    expect(answer.data.deferred).toEqual(ids.slice(20));
    expect(answer.data.candidates).toMatchObject([{ input: 'p21' }]);
    expect(answer.data.not_found).toMatchObject([{ input: 'XIST' }]);
    expect(answer.data.notice).toContain('at most 20 genes per call');
    expect(answer.text).toContain('**Deferred:**');
    expect(answer.text).not.toContain('Deferred, without sections');
    expect(atlas.requests).toHaveLength(1);
    expectSameSurfaces(answer, EMPTY);

    const rest = await bench.call({ genes: answer.data.deferred });
    expect(rest.data.genes.map(({ ensembl_id }) => ensembl_id)).toEqual(ids.slice(20));
    expect(rest.data.deferred).toEqual([]);
    expect(rest.data.notice).toBeUndefined();
    expectSameSurfaces(rest, EMPTY);
  });

  it('combines section-deferred (6–20 minus dropped) and unread (21–25) in order with sections', async () => {
    await bench.readFiles('interaction_consensus');
    const ids = pool.slice(0, 25);
    const droppedId = ids[10] ?? '';
    expect(droppedId).not.toBe('');
    atlas.answerSearches({
      ...ATLAS_TABLE,
      rows: copiesOf('CYP3A4', ids),
      withoutGenes: [droppedId],
    });

    const answer = await bench.call({ genes: ids, sections: ['interactions'] });
    expect(answer.data.genes).toHaveLength(19);
    expect(answer.data.genes.slice(0, 5).every((gene) => gene.interactions !== undefined)).toBe(
      true,
    );
    expect(answer.data.genes.slice(5).every((gene) => gene.interactions === undefined)).toBe(true);
    expect(answer.data.deferred).toEqual([...ids.slice(5, 10), ...ids.slice(11, 25)]);
    expect(answer.data.not_found).toEqual([{ input: droppedId, nearest: [] }]);
    expect(answer.data.notice).toContain('20');
    expect(answer.data.notice).toContain('5');
    expect(answer.text).toContain('**Deferred:**');
    expectSameSurfaces(answer, EMPTY);
  });

  it('counts aliases of one gene once before applying the 20-gene cap and rejects > 1,000 raw inputs', async () => {
    const ids = [SLC30A8, ALB, ...pool.slice(0, 18)];
    atlas.answerSearches({ ...ATLAS_TABLE, rows: copiesOf('CYP3A4', ids) });
    const raw = [
      'znt-8',
      'SLC30A8',
      'Q8IWU4',
      'slc30a8',
      'ALB',
      'P02768',
      'ENSG00000163631.18',
      ...pool.slice(0, 18),
    ];
    expect(raw).toHaveLength(25);
    const answer = await bench.call({ genes: raw });
    expect(answer.data.genes).toHaveLength(20);
    expect(answer.data.deferred).toEqual([]);
    expect(answer.data.notice).toBeUndefined();

    const tooManyRaw = [...BUNDLED_SNAPSHOT.genes.keys()].slice(0, 1001);
    const failure = await bench.fail({ genes: tooManyRaw });
    expect(failure.code).toBe(JsonRpcErrorCode.InvalidParams);
  });
});

describe('with HPA_CLAMP_LIMITS=false', () => {
  const strict = useTool(load, { env: { HPA_CLAMP_LIMITS: 'false' } });
  const pool = [...BUNDLED_SNAPSHOT.genes.keys()].filter((id) => id !== SLC30A8 && id !== ALB);

  it('refuses > 20 resolved genes as too_many_genes before any upstream call', async () => {
    const ids = pool.slice(0, 21);
    const failure = await strict.fail({ genes: ids });
    expect(failure).toMatchObject({
      code: JsonRpcErrorCode.ValidationError,
      reason: 'too_many_genes',
      message: '21 genes were given, and this tool reads at most 20 per call.',
      data: { requested: 21, cap: 20 },
    });
    expect(String(failure.recovery)).toContain('20');
    expect(strict.atlas.requests).toEqual([]);
  });

  it('accepts > 20 raw inputs that resolve to <= 20 distinct genes', async () => {
    const ids = [SLC30A8, ALB, ...pool.slice(0, 18)];
    strict.atlas.answerSearches({ ...ATLAS_TABLE, rows: copiesOf('CYP3A4', ids) });
    const raw = [
      'znt-8',
      'SLC30A8',
      'Q8IWU4',
      'slc30a8',
      'ALB',
      'P02768',
      'ENSG00000163631.18',
      ...pool.slice(0, 18),
    ];
    const answer = await strict.call({ genes: raw });
    expect(answer.data.genes).toHaveLength(20);
    expect(answer.data.deferred).toEqual([]);
  });

  it('refuses partner_limit > 1,000 as limit_too_large before any upstream call', async () => {
    const failure = await strict.fail({
      genes: ['EGFR'],
      sections: ['interactions'],
      partner_limit: 1001,
    });
    expect(failure).toMatchObject({
      code: JsonRpcErrorCode.ValidationError,
      reason: 'limit_too_large',
      message:
        'partner_limit was 1,001, and this tool returns at most 1,000 partners per gene per call.',
      data: { requested: 1001, cap: 1000 },
    });
    expect(String(failure.recovery)).toContain('partner_limit');
    expect(String(failure.recovery)).toContain('1,000');
    expect(String(failure.recovery)).toContain('partner_offset');
    expect(strict.atlas.requests).toEqual([]);
  });

  it('ignores partner_limit > 1,000 without throwing limit_too_large when sections omits interactions', async () => {
    strict.atlas.answerSearches(ATLAS_TABLE);
    const answer = await strict.call({
      genes: ['SLC30A8'],
      partner_limit: 2000,
    });
    expect(only(answer).symbol).toBe('SLC30A8');
    expect(answer.data.notice).toBe(
      'partner_limit needs interactions in sections, so it was not applied.',
    );
    expectSameSurfaces(answer, EMPTY);
  });
});
