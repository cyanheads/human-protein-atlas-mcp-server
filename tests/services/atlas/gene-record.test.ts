/**
 * @fileoverview Tests for gene records: what is read from a gene's XML, which
 * pictures it lists and in what order, and what a record in another form means.
 * @module tests/services/atlas/gene-record.test
 */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  type GeneRecord,
  PICTURE_KINDS,
  type PictureKind,
  type PictureRef,
} from '@/services/atlas/types.js';
import { settle, settleError } from '../../helpers/clock.js';
import { fails, importFresh, type Reply, sends, useFakeAtlas } from '../../helpers/fake-atlas.js';
import { GENE_IDS, geneRecordXml, UNKNOWN_GENE_TEXT } from '../../helpers/fixtures.js';
import { createScope } from '../../helpers/request-scope.js';

const IMAGES = 'https://images.proteinatlas.org/';

const atlas = useFakeAtlas();
let readGeneRecord: typeof import('@/services/atlas/gene-record.js').readGeneRecord;

beforeEach(async () => {
  ({ readGeneRecord } = await importFresh(() => import('@/services/atlas/gene-record.js')));
});

type Gene = Parameters<typeof geneRecordXml>[0];

const recordUrl = (gene: Gene) => `https://www.proteinatlas.org/${GENE_IDS[gene]}.xml`;

/** Reads a gene whose address gives this reply. */
const readFrom = (gene: Gene, reply: Reply, scope = createScope()): Promise<GeneRecord> => {
  atlas.on(recordUrl(gene), reply);
  return readGeneRecord(scope, GENE_IDS[gene]);
};

const read = (gene: Gene, xml = geneRecordXml(gene)): Promise<GeneRecord> =>
  settle(readFrom(gene, sends(xml)));

const ofKind = (record: GeneRecord, kind: PictureKind): PictureRef[] =>
  record.pictures.filter((picture) => picture.kind === kind);

/** The picture at an address below the picture host. */
function pictureAt(record: GeneRecord, path: string): PictureRef {
  const found = record.pictures.find(({ url }) => url === `${IMAGES}${path}`);
  if (!found) throw new Error(`No picture at ${path}.`);
  return found;
}

const files = (pictures: readonly PictureRef[]) =>
  pictures.map(({ url }) => url.replace(IMAGES, ''));

describe('the pictures of a gene', () => {
  // Counted in the XML: HPA's crops for the gene and for each antibody, then one per
  // sample, field of cells, or blot. A stack of focal planes is one field.
  it.each<[Gene, Record<PictureKind, number>]>([
    ['SLC30A8', { tissue: 24, cancer: 12, cell: 7, multiplex: 7, western_blot: 0 }],
    ['EGFR', { tissue: 15, cancer: 9, cell: 14, multiplex: 0, western_blot: 1 }],
    ['TP53', { tissue: 11, cancer: 0, cell: 8, multiplex: 10, western_blot: 1 }],
    ['OR4F5', { tissue: 0, cancer: 0, cell: 0, multiplex: 0, western_blot: 0 }],
  ])('are all listed for %s', async (gene, expected) => {
    const record = await read(gene);
    const counted = Object.fromEntries(
      PICTURE_KINDS.map((kind) => [kind, ofKind(record, kind).length]),
    );
    expect(counted).toEqual(expected);
  });

  it('start with those HPA chose for the gene, then go antibody by antibody', async () => {
    const record = await read('EGFR');
    // HPA018530 comes second in the record, and HPA chose its pictures for the gene.
    expect(files(ofKind(record, 'tissue'))).toEqual([
      '18530/41191_A_7_4_rna_selected.jpg',
      '18530/41191_A_1_7_rna_selected.jpg',
      '18530/ihc_selected.jpg',
      '18530/41191_A_7_2.jpg',
      '18530/41191_A_8_4.jpg',
      '18530/41191_A_9_4.jpg',
      '18530/41191_A_7_4.jpg',
      '18530/41191_A_2_7.jpg',
      '18530/41191_A_1_7.jpg',
      '18530/41191_A_3_7.jpg',
      '35/895_A_2_7_selected.jpg',
      '35/895_A_9_4.jpg',
      '35/895_A_1_7.jpg',
      '35/895_A_3_7.jpg',
      '35/895_A_2_7.jpg',
    ]);
    expect(ofKind(record, 'cancer').map(({ antibodyId }) => antibodyId)).toEqual([
      ...new Array<string>(6).fill('HPA018530'),
      ...new Array<string>(3).fill('CAB000035'),
    ]);
    expect(files(ofKind(record, 'cell'))).toEqual([
      '18530/144_E9_2_selected.jpg',
      '18530/2166_A10_65_selected.jpg',
      '18530/2200_D12_45_selected.jpg',
      '18530/144_E9_1_blue_red_green.jpg',
      '18530/144_E9_2_blue_red_green.jpg',
      '18530/2166_A10_32_blue_red_green.jpg',
      '18530/2166_A10_65_blue_red_green.jpg',
      '18530/2200_D12_12_blue_red_green.jpg',
      '18530/2200_D12_45_blue_red_green.jpg',
      '35/674_H5_6_selected.jpg',
      '35/674_H5_5_blue_red_green.jpg',
      '35/674_H5_6_blue_red_green.jpg',
      '35/668_H5_1_blue_red_green.jpg',
      '35/668_H5_2_blue_red_green.jpg',
    ]);
  });

  it('come grouped by kind, each led by the antibody to show by default', async () => {
    const record = await read('SLC30A8');
    const kinds = record.pictures.map(({ kind }) => kind);
    expect([...new Set(kinds)]).toEqual(['tissue', 'cancer', 'cell', 'multiplex']);
    expect(kinds).toEqual(
      [...kinds].sort((a, b) => PICTURE_KINDS.indexOf(a) - PICTURE_KINDS.indexOf(b)),
    );
    expect(ofKind(record, 'tissue')[0]?.antibodyId).toBe('HPA076165');
    expect(ofKind(record, 'cell')[0]?.antibodyId).toBe('HPA065953');
  });

  it('leave out cells with the protein knocked down', async () => {
    const xml = geneRecordXml('TP53');
    expect(xml.match(/\/si3_/g)).toHaveLength(8);
    const record = await read('TP53', xml);
    expect(record.pictures.filter(({ url }) => url.includes('/si3_'))).toEqual([]);
  });
});

describe('a picture of normal tissue', () => {
  it('has the reading of the tissue and the donor of the sample', async () => {
    const record = await read('SLC30A8');
    expect(pictureAt(record, '76165/166123_A_2_3.jpg')).toEqual({
      antibodyId: 'HPA076165',
      kind: 'tissue',
      name: 'pancreas',
      reliability: 'enhanced',
      representative: false,
      view: 'whole',
      url: `${IMAGES}76165/166123_A_2_3.jpg`,
      cellTypes: [
        {
          cellType: 'exocrine glandular cells',
          level: 'not detected',
          intensity: 'negative',
          quantity: 'none',
          location: 'none',
        },
        {
          cellType: 'pancreatic endocrine cells',
          level: 'high',
          intensity: 'strong',
          quantity: '>75%',
          location: 'cytoplasmic/membranous',
        },
      ],
      patient: {
        sex: 'Female',
        age: '58',
        patientId: '5075',
        tissueNotes: [
          'Normal tissue, NOS',
          'Adipose tissue',
          'Pancreas',
          'Peripheral nerve tissue',
        ],
      },
    });
  });

  it('is named without the number of its sample', async () => {
    const record = await read('SLC30A8');
    const skin = ofKind(record, 'tissue').filter(({ name }) => name === 'skin');
    expect(skin).toHaveLength(6);
    expect(skin.map(({ cellTypes }) => cellTypes?.length)).toEqual([4, 4, 4, 1, 1, 1]);
    // One slide can be listed under two tissues.
    const shared = record.pictures.filter(({ url }) => url === `${IMAGES}76165/166123_B_1_7.jpg`);
    expect(shared.map(({ name }) => name)).toEqual(['adipose tissue', 'soft tissue']);
  });

  it('spells cell types as the search API does', async () => {
    const tp53 = await read('TP53');
    const typesAt = (path: string) =>
      pictureAt(tp53, path).cellTypes?.map(({ cellType }) => cellType);
    expect(typesAt('2973/6986_B_7_1.jpg')).toEqual([
      'fibroblasts',
      'keratinocytes',
      'Langerhans',
      'melanocytes',
    ]);
    expect(typesAt('2973/6986_A_9_3.jpg')?.slice(2, 4)).toEqual([
      'enterocytes',
      'enterocytes - Microvilli',
    ]);
  });

  it.each(['na', 'NA', 'not set', ' ', ''])(
    'leaves out a reading written as "%s"',
    async (blank) => {
      const xml = geneRecordXml('SLC30A8').replaceAll('&gt;75%</quantity>', `${blank}</quantity>`);
      const record = await read('SLC30A8', xml);
      const reading = pictureAt(record, '76165/166123_A_2_3.jpg').cellTypes?.[1];
      expect(reading).toEqual({
        cellType: 'pancreatic endocrine cells',
        level: 'high',
        intensity: 'strong',
        location: 'cytoplasmic/membranous',
      });
    },
  );
});

describe('a crop HPA chose', () => {
  it('has the donor of the sample it was cut from', async () => {
    const record = await read('SLC30A8');
    const ofGene = pictureAt(record, '76165/166123_A_2_3_rna_selected.jpg');
    expect(ofGene).toMatchObject({ name: 'pancreas', representative: true, view: 'crop' });
    expect(ofGene.patient).toMatchObject({ patientId: '5075', sex: 'Female', age: '58' });
    expect(ofGene.cellTypes).toHaveLength(2);

    const ofAntibody = pictureAt(record, '76165/166123_A_1_3_selected.jpg');
    expect(ofAntibody.patient).toMatchObject({ patientId: '4156', sex: 'Male', age: '57' });
    expect(ofAntibody.caption).toBe(
      'Immunohistochemical staining of human pancreas shows strong cytoplasmic positivity in islets of Langerhans.',
    );
  });

  it('is known by its caption when its file name says nothing', async () => {
    const crop = pictureAt(await read('EGFR'), '18530/ihc_selected.jpg');
    expect(crop).toMatchObject({ name: 'placenta', representative: true, view: 'crop' });
    expect(crop.cellTypes).toHaveLength(6);
    expect(crop).not.toHaveProperty('patient');
  });

  it('has no reading when the caption fits two samples of a tissue', async () => {
    const crop = pictureAt(await read('TP53'), '2973/ihc_selected.jpg');
    expect(crop.name).toBe('skin');
    expect(crop).not.toHaveProperty('cellTypes');
    expect(crop).not.toHaveProperty('patient');
  });
});

describe('a picture of a tumor', () => {
  it('has the reading of its own patient, for each of the samples', async () => {
    const carcinoid = ofKind(await read('SLC30A8'), 'cancer').filter(
      ({ name }) => name === 'carcinoid',
    );
    expect(carcinoid.map(({ patient }) => [patient?.patientId, patient?.level])).toEqual([
      ['1877', 'not detected'],
      ['2618', 'medium'],
      ['2618', 'medium'],
      ['2806', 'not detected'],
      ['2806', 'not detected'],
      ['3049', 'not detected'],
      ['3049', 'not detected'],
    ]);
    expect(carcinoid[1]?.patient).toEqual({
      sex: 'Male',
      age: '41',
      patientId: '2618',
      level: 'medium',
      intensity: 'moderate',
      quantity: '75%-25%',
      location: 'cytoplasmic/membranous',
      tissueNotes: ['Carcinoid, malignant, NOS', 'Pancreas'],
    });
    // The record only counts patients per level here.
    expect(carcinoid[1]).not.toHaveProperty('cellTypes');
  });
});

describe('a picture of cells', () => {
  const colors = (path: string) => ({
    blue: `${IMAGES}${path}_blue.jpg`,
    green: `${IMAGES}${path}_green.jpg`,
    red: `${IMAGES}${path}_red.jpg`,
    yellow: `${IMAGES}${path}_yellow.jpg`,
  });
  const filesOf = ({ channelFiles = [] }: PictureRef) =>
    Object.fromEntries(channelFiles.map(({ color, url }) => [color, url]));

  it('shows three of the four colors that have a file', async () => {
    const field = pictureAt(await read('SLC30A8'), '65953/2116_G5_2_blue_red_green.jpg');
    expect(field).toMatchObject({
      name: 'U2OS',
      locations: ['vesicles'],
      reliability: 'supported',
      scaleUmPerPx: 0.0801276,
      channels: [
        { color: 'blue', marks: 'Nucleus' },
        { color: 'red', marks: 'Microtubules' },
        { color: 'green', marks: 'Target protein' },
      ],
    });
    expect(filesOf(field)).toEqual(colors('65953/2116_G5_2'));
    expect(field).not.toHaveProperty('zIndex');
  });

  it('says so when the protein was seen nowhere', async () => {
    const field = pictureAt(await read('SLC30A8'), '65953/2158_D2_1_blue_red_green.jpg');
    expect(field).toMatchObject({ name: 'HEL', locations: [] });
  });

  it('is a crop without a scale, but with the files of its field', async () => {
    const crop = pictureAt(await read('SLC30A8'), '65953/2116_G5_2_selected.jpg');
    expect(crop).toMatchObject({ name: 'U2OS', view: 'crop', representative: true });
    expect(crop.caption).toContain('shows localization to vesicles');
    expect(crop).not.toHaveProperty('scaleUmPerPx');
    expect(filesOf(crop)).toEqual(colors('65953/2116_G5_2'));
  });

  it('is the plane HPA selected of a stack', async () => {
    const stacks = ofKind(await read('EGFR'), 'cell').filter(
      ({ view, zPlanes }) => view === 'whole' && zPlanes !== undefined,
    );
    expect(stacks.map(({ name, zIndex, zPlanes }) => [name, zIndex, zPlanes])).toEqual([
      ['hTERT-RPE1 (serum starved)', 6, 12],
      ['hTERT-RPE1 (serum starved)', 7, 12],
      ['Sperm', 2, 5],
      ['Sperm', 5, 5],
    ]);
    expect(stacks[2]?.channelFiles?.map(({ marks }) => marks)).toEqual([
      'Nucleus',
      'Flagella',
      'Target protein',
      'Mitochondria',
    ]);
  });

  it('is the first plane of a stack without a selected one', async () => {
    const xml = geneRecordXml('EGFR').replaceAll('z_selected="true"', 'z_selected="false"');
    const sperm = ofKind(await read('EGFR', xml), 'cell').filter(({ name }) => name === 'Sperm');
    expect(sperm.filter(({ view }) => view === 'whole').map(({ zIndex }) => zIndex)).toEqual([
      1, 1,
    ]);
  });
});

describe('a multiplex picture', () => {
  it('has a file for each color, and shows the antibody alone', async () => {
    const path = 'ih_multiplex/76165/20467532_2C';
    const sample = pictureAt(await read('SLC30A8'), `${path}_3.jpg`);
    expect(sample).toMatchObject({
      name: 'pancreas',
      panel: 'Pancreas',
      view: 'whole',
      patient: { sex: 'Female', age: '73', patientId: '2557' },
      channels: [{ color: 'green', marks: 'Antibody' }],
    });
    expect(sample.channelFiles).toEqual([
      { color: 'blue', marks: 'DAPI', url: `${IMAGES}${path}_0.jpg` },
      { color: 'gray', marks: 'epsilon cells', url: `${IMAGES}${path}_1.jpg` },
      { color: 'red', marks: 'pp cells', url: `${IMAGES}${path}_2.jpg` },
      { color: 'green', marks: 'Antibody', url: `${IMAGES}${path}_3.jpg` },
      { color: 'cyan', marks: 'alpha cells', url: `${IMAGES}${path}_4.jpg` },
      { color: 'yellow', marks: 'delta cells', url: `${IMAGES}${path}_5.jpg` },
      { color: 'magenta', marks: 'beta cells', url: `${IMAGES}${path}_6.jpg` },
    ]);
  });

  it('is first the crop HPA chose, with the colors it shows', async () => {
    const [crop] = ofKind(await read('SLC30A8'), 'multiplex');
    expect(crop).toMatchObject({
      url: `${IMAGES}ih_multiplex/76165/20467532_2C_3_6_3986_200x200.jpg`,
      caption:
        'Multiplex immunofluorescence staining of pancreas shows cytoplasmic localization in beta cells.',
      channels: [
        { color: 'green', marks: 'Antibody' },
        { color: 'magenta', marks: 'beta cells' },
      ],
      patient: { patientId: '2557' },
      view: 'crop',
    });
    // The record writes "not set" where no location was read.
    expect(crop?.cellTypes).toEqual([
      { cellType: 'alpha cells', overlap: 'no overlap' },
      { cellType: 'delta cells', overlap: 'no overlap' },
      { cellType: 'pp cells', overlap: '50%-25%', location: 'nuclear' },
      { cellType: 'beta cells', overlap: '>75%', location: 'cytoplasm' },
      { cellType: 'epsilon cells', overlap: 'no overlap' },
    ]);
  });

  it('belongs to one of two panels for the same tissue', async () => {
    const pictures = ofKind(await read('TP53'), 'multiplex');
    expect(new Set(pictures.map(({ name }) => name))).toEqual(new Set(['testis']));
    const crops = pictures.filter(({ view }) => view === 'crop');
    expect(crops.map(({ panel, patient }) => [panel, patient?.patientId])).toEqual([
      ['Spermatogonia', '4485'],
      ['Spermatocytes', '4506'],
    ]);
    expect(crops[1]?.channels).toEqual([
      { color: 'green', marks: 'Antibody' },
      { color: 'yellow', marks: 'spermatocytes 1' },
    ]);
    for (const panel of ['Spermatogonia', 'Spermatocytes']) {
      expect(pictures.filter((picture) => picture.panel === panel)).toHaveLength(5);
    }
  });
});

describe('a western blot', () => {
  it('is the large copy on the main host, with its lanes', async () => {
    const [blot] = ofKind(await read('EGFR'), 'western_blot');
    expect(blot).toEqual({
      antibodyId: 'CAB000035',
      caption: 'Band of predicted size in kDa (+/-20%) with additional bands present.',
      kind: 'western_blot',
      lanes: ['Marker', 'RT-4', 'U-251MG', 'A-431', 'Liver', 'Tonsil'],
      name: 'CAB000035',
      reliability: 'supported',
      representative: false,
      url: 'https://www.proteinatlas.org/images_western_blot/35.jpg',
      view: 'whole',
    });
  });
});

describe('the rest of a record', () => {
  it('says who the gene is, and sums up its staining and locations', async () => {
    await expect(read('SLC30A8')).resolves.toMatchObject({
      symbol: 'SLC30A8',
      ensemblId: 'ENSG00000164756',
      majorVersion: '26',
      staining: {
        summary: 'Strong cytoplasmic expression in Islets of Langerhans.',
        cancerSummary: {
          antibodyId: 'HPA076165',
          text: 'Moderate cytoplasmic positivity was observed in a single case of carcinoid. Remaining cancer tissues were negative.',
        },
        reliability: 'enhanced',
        reliabilityBasis: 'High consistency between antibody staining and RNA expression data.',
      },
      subcellular: {
        summary: 'Localized to the plasma membrane and vesicles.',
        locations: [
          { name: 'plasma membrane', role: 'main', goId: 'GO:0005886' },
          { name: 'vesicles', role: 'main', goId: 'GO:0043231' },
        ],
      },
    });
  });

  it('lists each antibody with the verdict of each assay', async () => {
    const { antibodies } = await read('SLC30A8');
    const arrayBasis =
      'Pass with single peak corresponding to interaction only with its own antigen.';
    expect(antibodies).toEqual([
      {
        id: 'HPA065953',
        clonality: 'pAb',
        firstRelease: '23.0',
        cellLines: [
          { name: 'EFO-21', locations: ['plasma membrane'] },
          { name: 'HEL', locations: [] },
          { name: 'U2OS', locations: ['vesicles'] },
        ],
        tumorStaining: [],
        validation: [
          { assay: 'immunofluorescence', verdict: 'supported' },
          { assay: 'protein_array', verdict: 'supported', basis: arrayBasis },
        ],
      },
      {
        id: 'HPA076165',
        clonality: 'pAb',
        firstRelease: '18.0',
        rrid: 'AB_2732304',
        cellLines: [],
        // The record leaves out the levels no patient had.
        tumorStaining: [
          { cancer: 'carcinoid', high: 0, medium: 1, low: 0, notDetected: 3 },
          { cancer: 'pancreatic cancer', high: 0, medium: 0, low: 0, notDetected: 8 },
        ],
        validation: [
          {
            assay: 'staining',
            verdict: 'enhanced',
            basis:
              'High consistency between antibody staining and RNA expression data. Consistent with extensive gene/protein characterization data.',
          },
          { assay: 'protein_array', verdict: 'supported', basis: arrayBasis },
        ],
      },
    ]);
  });

  it.each([
    ['a level HPA did not have before', 'count="1">medium<', 'count="1">moderate<'],
    ['a count that is no number', 'count="1">medium<', 'count="some">medium<'],
  ])('leaves out the counts of a cancer with %s', async (_, known, changed) => {
    const xml = geneRecordXml('SLC30A8');
    expect(xml).toContain(known);
    const { antibodies } = await read('SLC30A8', xml.replace(known, changed));
    expect(antibodies[1]?.tumorStaining.map(({ cancer }) => cancer)).toEqual(['pancreatic cancer']);
  });

  it('gives a verdict that repeats once, and a knockdown its own', async () => {
    const validationOf = (record: GeneRecord, id: string) =>
      record.antibodies.find((antibody) => antibody.id === id)?.validation;
    const immunofluorescence = { assay: 'immunofluorescence', verdict: 'supported' };
    // Cell lines, cilia, and sperm were each found "supported".
    expect(validationOf(await read('EGFR'), 'HPA018530')?.slice(1, -1)).toEqual([
      immunofluorescence,
    ]);
    expect(validationOf(await read('TP53'), 'HPA051244')?.slice(0, 2)).toEqual([
      { assay: 'immunofluorescence', verdict: 'enhanced' },
      {
        assay: 'immunofluorescence',
        verdict: 'enhanced',
        basis: 'Significant downregulation > 25% by one siRNA.',
      },
    ]);
  });

  it('lists transcripts by dataset, and orthologs', async () => {
    const { transcripts, orthologs } = await read('EGFR');
    expect(transcripts.filter(({ dataset }) => dataset === 'hpa')).toHaveLength(7);
    expect(transcripts.filter(({ dataset }) => dataset === 'gtex')).toHaveLength(6);
    expect(transcripts[0]).toEqual({
      id: 'ENST00000275493',
      name: 'EGFR-201',
      class: 'Low tissue specificity',
      dataset: 'hpa',
    });
    expect(orthologs).toHaveLength(4);
    expect(orthologs[1]).toEqual({
      species: 'mouse',
      ensemblId: 'ENSMUSG00000020122',
      rank: 1,
      identityPercent: 90.4,
    });
  });

  it('is short for a gene without an antibody', async () => {
    await expect(read('OR4F5')).resolves.toEqual({
      symbol: 'OR4F5',
      ensemblId: 'ENSG00000186092',
      majorVersion: '26',
      antibodies: [],
      pictures: [],
      orthologs: [],
      transcripts: ['hpa', 'gtex'].map((dataset) => ({
        id: 'ENST00000641515',
        name: 'OR4F5-201',
        class: 'Not detected',
        dataset,
      })),
    });
  });
});

describe('a record that can not be used', () => {
  const RECORD = geneRecordXml('OR4F5');

  it('is asked for again when it is cut off, then kept', async () => {
    atlas.on(recordUrl('OR4F5'), sends(RECORD.slice(0, 700)), sends(RECORD));
    const readAgain = () => settle(readGeneRecord(createScope(), GENE_IDS.OR4F5));
    await expect(readAgain()).resolves.toMatchObject({ symbol: 'OR4F5' });
    await expect(readAgain()).resolves.toMatchObject({ symbol: 'OR4F5' });
    expect(atlas.requests).toHaveLength(2);
  });

  it('is an outage when it stays cut off', async () => {
    await expect(
      settleError(readFrom('OR4F5', sends(RECORD.slice(0, 700)))),
    ).resolves.toMatchObject({ data: { reason: 'upstream_unavailable', attempts: 3 } });
  });

  it.each<[what: string, xml: string]>([
    [
      'declares a document type',
      RECORD.replace('<proteinAtlas', '<!DOCTYPE proteinAtlas [<!ENTITY a "b">]>\n<proteinAtlas'),
    ],
    ['has no entry', RECORD.replaceAll('entry', 'item')],
    ['has no name', RECORD.replaceAll('name>', 'label>')],
    ['has no Ensembl ID', RECORD.replace('db="Ensembl"', 'db="Other"')],
    ['has no version', RECORD.replace('version="26"', '')],
  ])('is a change of HPA when it %s', async (_what, xml) => {
    await expect(settleError(readFrom('OR4F5', sends(xml)))).resolves.toMatchObject({
      code: JsonRpcErrorCode.SerializationError,
      data: { reason: 'upstream_changed' },
    });
    expect(atlas.requests).toHaveLength(1);
  });
});

describe('the release behind a record', () => {
  const NEXT = geneRecordXml('OR4F5').replace('version="26"', 'version="27"');
  const moved = new Error('HPA moved.');
  const moving = () => createScope({ confirmRelease: () => Promise.reject(moved) });
  const unknown = sends(UNKNOWN_GENE_TEXT, { status: 404 });

  it('is not asked about when the major version is the one in use', async () => {
    const scope = createScope({ release: { version: '26.1', date: '2027-06-01' } });
    await settle(readFrom('OR4F5', sends(geneRecordXml('OR4F5')), scope));
    expect(scope.confirmRelease).not.toHaveBeenCalled();
  });

  it('is asked about when the record is from another major version', async () => {
    const scope = createScope();
    await expect(settle(readFrom('OR4F5', sends(NEXT), scope))).resolves.toMatchObject({
      majorVersion: '27',
    });
    expect(scope.confirmRelease).toHaveBeenCalledOnce();
    expect(await settleError(readFrom('OR4F5', sends(NEXT), moving()))).toBe(moved);
  });

  it('is asked about before a gene is said to be missing', async () => {
    const scope = createScope();
    await expect(settleError(readFrom('OR4F5', unknown, scope))).resolves.toMatchObject({
      code: JsonRpcErrorCode.NotFound,
      message: expect.stringContaining('ENSG00000186092'),
      data: { reason: 'gene_not_found', ensemblId: 'ENSG00000186092' },
    });
    expect(scope.confirmRelease).toHaveBeenCalledOnce();
    expect(await settleError(readFrom('OR4F5', unknown, moving()))).toBe(moved);
  });

  it('is not asked about for an outage', async () => {
    const scope = createScope();
    await settleError(readFrom('OR4F5', fails(503), scope));
    expect(scope.confirmRelease).not.toHaveBeenCalled();
  });
});
