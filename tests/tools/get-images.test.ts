/**
 * @fileoverview Tests for `hpa_get_images`: which pictures are shown, what is said about
 * them, and what is left of an answer when one can't be shown.
 * @module tests/tools/get-images.test
 */

import type { z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { runToolContract } from '@cyanheads/mcp-ts-core/testing';
import { describe, expect, it } from 'vitest';
import { settle, until } from '../helpers/clock.js';
import { delayed, fails, hangs, type Reply, sends } from '../helpers/fake-atlas.js';
import { GENE_IDS, geneRecordXml, PICTURES, UNKNOWN_GENE_TEXT } from '../helpers/fixtures.js';
import { expectSameSurfaces } from '../helpers/surfaces.js';
import {
  answered,
  finishOnNewRelease,
  HPA_CREDIT,
  RELEASE_LINE,
  SAVED_RELEASE,
  type ToolAnswer,
  type ToolBench,
  useTool,
} from '../helpers/tool-bench.js';

const load = async () =>
  (await import('@/mcp-server/tools/definitions/get-images.tool.js')).getImagesTool;
type ImagesTool = Awaited<ReturnType<typeof load>>;
type Input = z.input<ImagesTool['input']>;

/** An answer with the picture blocks of `content[]`. */
interface Answer extends ToolAnswer<ImagesTool> {
  readonly blocks: readonly { data: string; mimeType: string; type: string }[];
}

type RecordGene = Parameters<typeof geneRecordXml>[0];

const IMAGES = 'https://images.proteinatlas.org/';
const CELL_CREDIT = 'Subcellular data: Thul PJ et al., Science 2017, doi:10.1126/science.aal3321.';

const TISSUE_SCOPE =
  'The levels of the cell types are one reading of the tissue with this antibody, over all its samples, so a single picture can look weaker or stronger.';
const TUMOR_SCOPE =
  "The level of a tumor is one reading of the patient's tumor, over all its pictures, so a single picture can look weaker or stronger.";
const CELL_SCOPE =
  'The places the protein was seen are for the cell line, over all its pictures, not for each one.';
const MULTIPLEX_SCOPE =
  'The overlap with each cell type is one reading of the tissue, over all its samples, not of a single picture.';

const recordUrl = (gene: RecordGene) => `https://www.proteinatlas.org/${GENE_IDS[gene]}.xml`;
const sendsXml = (xml: string): Reply =>
  sends(xml, { headers: { 'content-type': 'application/xml' } });

/** The start of a JPEG, and a byte that tells it from the others. */
const jpeg = (mark: number) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, mark]);
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]);

/** Calls through the framework, as a client does, and keeps the picture blocks. */
async function show(
  bench: ToolBench<ImagesTool>,
  input: Omit<Input, 'names'> & { names?: unknown },
): Promise<Answer> {
  const result = await settle(runToolContract(bench.tool, input as never));
  const [first, ...blocks] = result.content;
  const text = result.content.map((part) => (part.type === 'text' ? part.text : '')).join('\n\n');
  if (result.isError || first?.type !== 'text') throw new Error(`The call failed: ${text}`);
  return {
    data: result.structuredContent as Answer['data'],
    text,
    blocks: blocks.flatMap((block) => (block.type === 'image' ? [block] : [])),
  };
}

/** Parts the lines that hold a value beside another, or beside the server's own words. */
const oneValueEach = (text: string): string =>
  text
    .replace(/^## (\w+): .*$/m, '## $1')
    .replace(/^### Image \d+: /gm, '### ')
    .replace(/^(\*\*File:\*\* .*), (\d+) bytes/gm, '$1; $2')
    .replace(/^\*\*Colors:\*\* .*$/gm, (line) => line.replaceAll(' = ', '; '));

/** What the text says that is no value of the result: how links read, and what a table is. */
const OWN_WORDS = [
  'picture',
  'Human Protein Atlas',
  "HPA's reading of the whole tissue, not of this picture alone:",
  'all',
  'nowhere in this cell line',
];

/**
 * Fails unless the picture blocks are the pictures of the result, in its order, and the
 * text has every other value.
 */
function expectSameContent({ blocks, data, text }: Answer): void {
  expect(blocks).toEqual(
    data.pictures.map((picture) => ({
      type: 'image',
      data: picture.data,
      mimeType: picture.mime_type,
    })),
  );
  for (const picture of data.pictures) {
    expect(Buffer.from(picture.data, 'base64')).toHaveLength(picture.bytes);
  }
  const pictures = data.pictures.map(({ data: _shownAsBlock, ...picture }) => picture);
  expectSameSurfaces({ data: { ...data, pictures }, text: oneValueEach(text) }, [
    ...OWN_WORDS,
    // How many are shown.
    String(pictures.length),
  ]);
}

const namesOf = ({ data }: Answer) => data.pictures.map(({ name }) => name);

/** The end of each address, which names the sample and the copy. */
const filesOf = ({ data }: Answer) =>
  data.pictures.map(({ image_url }) => image_url.split('/').at(-1));

describe('hpa_get_images', () => {
  const bench = useTool(load);
  const { atlas } = bench;

  const hasRecord = (gene: RecordGene, xml = geneRecordXml(gene)) =>
    atlas.on(recordUrl(gene), sendsXml(xml));

  /** Answers these addresses, each with a picture of its own. */
  const hasPictures = (...paths: readonly string[]) => {
    for (const [index, path] of paths.entries()) {
      atlas.on(`${IMAGES}${path}`, sends(jpeg(index)));
    }
  };

  /** What was asked for after the record. */
  const asked = () => atlas.urls.slice(1).map((url) => url.replace(IMAGES, ''));

  describe('pictures', () => {
    it('of multiplex staining come with the reading of each cell type', async () => {
      hasRecord('SLC30A8').on(
        `${IMAGES}ih_multiplex/76165/20467532_2C_3_6_3986_200x200.jpg`,
        sends(PICTURES.multiplexCrop),
      );
      const answer = await show(bench, { gene: 'SLC30A8', kind: 'multiplex' });
      const data = Buffer.from(PICTURES.multiplexCrop).toString('base64');
      expect(answer.data).toEqual({
        symbol: 'SLC30A8',
        ensembl_id: GENE_IDS.SLC30A8,
        uniprot: ['Q8IWU4'],
        description: 'Solute carrier family 30 member 8',
        inputs: ['SLC30A8'],
        kind: 'multiplex',
        size: 'medium',
        pictures: [
          {
            name: 'pancreas',
            panel: 'Pancreas',
            view: 'crop',
            antibody_id: 'HPA076165',
            caption:
              'Multiplex immunofluorescence staining of pancreas shows cytoplasmic localization in beta cells.',
            channels: [
              { color: 'green', marks: 'Antibody' },
              { color: 'magenta', marks: 'beta cells' },
            ],
            cell_types: [
              { cell_type: 'alpha cells', overlap: 'no overlap' },
              { cell_type: 'delta cells', overlap: 'no overlap' },
              { cell_type: 'pp cells', overlap: '50%-25%', location: 'nuclear' },
              { cell_type: 'beta cells', overlap: '>75%', location: 'cytoplasm' },
              { cell_type: 'epsilon cells', overlap: 'no overlap' },
            ],
            patient: { sex: 'Female', age: '73', patient_id: '2557' },
            mime_type: 'image/jpeg',
            bytes: 12239,
            data,
            image_url: `${IMAGES}ih_multiplex/76165/20467532_2C_3_6_3986_200x200.jpg`,
            page_url: 'https://v26.proteinatlas.org/ENSG00000164756-SLC30A8/tissue/pancreas',
          },
        ],
        total: 1,
        unavailable: [],
        available: [
          { kind: 'multiplex', antibody_id: 'HPA076165', pictures: 6, names: ['pancreas'] },
        ],
        other_kinds: [
          { kind: 'tissue', pictures: 20 },
          { kind: 'cancer', pictures: 12 },
          { kind: 'cell', pictures: 6 },
        ],
        caveats: [MULTIPLEX_SCOPE],
        release: RELEASE_LINE,
        credit: HPA_CREDIT,
      });
      expect(answer.blocks).toEqual([{ type: 'image', data, mimeType: 'image/jpeg' }]);
      expectSameContent(answer);
    });

    it('stand in blocks after the text, in the order the text describes them', async () => {
      hasRecord('SLC30A8');
      hasPictures(
        '76165/166123_A_7_4_rna_selected.jpg',
        '76165/166123_A_8_3_rna_selected.jpg',
        '76165/166123_A_1_3_selected.jpg',
      );
      atlas.on(`${IMAGES}76165/166123_A_2_3_rna_selected.jpg`, sends(png));
      const answer = await show(bench, { gene: 'SLC30A8' });
      expect(namesOf(answer)).toEqual(['liver', 'colon', 'pancreas', 'pancreas']);
      expect(answer.blocks.map(({ data }) => [...Buffer.from(data, 'base64')])).toEqual([
        [...jpeg(0)],
        [...jpeg(1)],
        [...png],
        [...jpeg(2)],
      ]);
      expect(answer.blocks.map(({ mimeType }) => mimeType)).toEqual([
        'image/jpeg',
        'image/jpeg',
        'image/png',
        'image/jpeg',
      ]);
      const places = ['Image 1: liver', 'Image 2: colon', 'Image 3: pancreas', 'Image 4: pancreas'];
      const at = places.map((title) => answer.text.indexOf(title));
      expect(at).not.toContain(-1);
      expect(at).toEqual(at.toSorted((one, other) => one - other));
      // Read before the pictures, because it changes how each one is seen.
      expect(answer.text.indexOf(TISSUE_SCOPE)).toBeLessThan(at[0] ?? 0);
      expect(answer.data.caveats).toEqual([TISSUE_SCOPE]);
      expect(answer.data).not.toHaveProperty('notice');
      expect(answer.data).not.toHaveProperty('next_offset');
      expectSameContent(answer);
    });

    it('of normal tissue have the reading of the tissue, and the donor', async () => {
      hasRecord('SLC30A8');
      hasPictures('76165/166123_A_3_3_medium.jpg');
      const answer = await show(bench, { gene: 'SLC30A8', names: ['pancreas'] });
      expect(answer.data.pictures).toEqual([
        {
          name: 'pancreas',
          view: 'whole',
          antibody_id: 'HPA076165',
          reliability: 'enhanced',
          cell_types: [
            {
              cell_type: 'exocrine glandular cells',
              level: 'not_detected',
              intensity: 'negative',
              quantity: 'none',
              location: 'none',
            },
            {
              cell_type: 'pancreatic endocrine cells',
              level: 'high',
              intensity: 'strong',
              quantity: '>75%',
              location: 'cytoplasmic/membranous',
            },
          ],
          patient: {
            sex: 'Female',
            age: '45',
            patient_id: '2295',
            tissue_notes: ['Normal tissue, NOS', 'Pancreas'],
          },
          mime_type: 'image/jpeg',
          bytes: 5,
          data: Buffer.from(jpeg(0)).toString('base64'),
          image_url: `${IMAGES}76165/166123_A_3_3_medium.jpg`,
          page_url: 'https://v26.proteinatlas.org/ENSG00000164756-SLC30A8/tissue/pancreas',
        },
      ]);
      expect(answer.data.total).toBe(1);
      expectSameContent(answer);
    });

    it('of a tissue HPA read twice are two, one for each reading', async () => {
      hasRecord('SLC30A8');
      hasPictures('76165/166123_B_8_1_medium.jpg', '76165/166123_B_5_8_medium.jpg');
      const answer = await show(bench, { gene: 'SLC30A8', names: ['skin'] });
      expect(
        answer.data.pictures.map(({ name, sample, patient, cell_types }) => [
          name,
          sample,
          patient?.patient_id,
          cell_types?.map(({ cell_type }) => cell_type),
        ]),
      ).toEqual([
        ['skin', 1, '2572', ['fibroblasts', 'keratinocytes', 'Langerhans', 'melanocytes']],
        ['skin', 2, '4406', ['epidermal cells']],
      ]);
      expectSameContent(answer);
    });

    it('of a tissue stained with two panels are two, each with its panel', async () => {
      hasRecord('TP53');
      hasPictures(
        'ih_multiplex/39239/20463129_1A_2_6_1511_200x200.jpg',
        'ih_multiplex/39239/20460579_2A_2_5_749_200x200.jpg',
      );
      const answer = await show(bench, { gene: 'TP53', kind: 'multiplex', names: ['testis'] });
      expect(answer.data.pictures.map(({ panel, view }) => [panel, view])).toEqual([
        ['Spermatogonia', 'crop'],
        ['Spermatocytes', 'crop'],
      ]);
      expectSameContent(answer);
    });

    it('of a stack give the focal plane that is shown, and colors of their own', async () => {
      hasRecord('EGFR');
      hasPictures('18530/2200_D12_12_blue_red_green_medium.jpg');
      const answer = await show(bench, { gene: 'EGFR', kind: 'cell', names: ['sperm'] });
      const [picture] = answer.data.pictures;
      expect(picture).toMatchObject({
        name: 'Sperm',
        z_index: 2,
        z_planes: 5,
        channels: [
          { color: 'blue', marks: 'Nucleus' },
          { color: 'red', marks: 'Flagella' },
          { color: 'green', marks: 'Target protein' },
        ],
        locations: ['plasma membrane', 'mid piece', 'principal piece', 'end piece'],
      });
      expect(answer.data.credit).toBe(`${HPA_CREDIT} ${CELL_CREDIT}`);
      expect(answer.data.caveats).toEqual([CELL_SCOPE]);
      expectSameContent(answer);
    });

    it('of cells say when HPA saw the protein nowhere', async () => {
      hasRecord('SLC30A8');
      hasPictures('65953/2158_D2_1_blue_red_green_medium.jpg');
      const answer = await show(bench, { gene: 'SLC30A8', kind: 'cell', names: ['HEL'] });
      expect(answer.data.pictures[0]?.locations).toEqual([]);
      expect(answer.text).toContain('**Protein seen in:** nowhere in this cell line');
      expectSameContent(answer);
    });

    it('of a blot have its lanes, and come from the main host', async () => {
      const url = 'https://www.proteinatlas.org/images_western_blot/35.jpg';
      hasRecord('EGFR').on(url, sends(jpeg(1)));
      const answer = await show(bench, { gene: 'EGFR', kind: 'western_blot' });
      const [picture] = answer.data.pictures;
      expect(picture).toMatchObject({
        name: 'CAB000035',
        antibody_id: 'CAB000035',
        reliability: 'supported',
        caption: 'Band of predicted size in kDa (+/-20%) with additional bands present.',
        image_url: url,
        page_url: 'https://v26.proteinatlas.org/ENSG00000146648-EGFR/summary/antibody',
      });
      expect(picture?.lanes?.[0]).toBe('Marker');
      expect(answer.data.available).toEqual([
        { kind: 'western_blot', antibody_id: 'CAB000035', pictures: 1 },
      ]);
      expect(answer.data.caveats).toEqual([]);
      expect(answer.data).not.toHaveProperty('notice');
      expectSameContent(answer);
    });
  });

  describe('a tumor', () => {
    it('has the reading of its patient, over all pictures, and a way to see the others', async () => {
      // The same donor, stained with another antibody, was read on its own.
      hasRecord('EGFR', geneRecordXml('EGFR').replace('<patientId>55<', '<patientId>1898<'));
      hasPictures('18530/41188_A_2_3_medium.jpg');
      const answer = await show(bench, { gene: 'EGFR', kind: 'cancer' });
      expect(answer.data.pictures.map(({ name, patient }) => [name, patient])).toEqual([
        [
          'colorectal cancer',
          {
            sex: 'Male',
            age: '71',
            patient_id: '1898',
            level: 'low',
            intensity: 'moderate',
            quantity: '<25%',
            location: 'cytoplasmic/membranous',
            tissue_notes: ['Adenocarcinoma, NOS', 'Colon'],
            pictures_read: 2,
          },
        ],
      ]);
      expect(answer.data.caveats).toEqual([`${TUMOR_SCOPE} Pass all_samples to see the others.`]);
      expect(answer.data.pictures[0]?.page_url).toBe(
        'https://v26.proteinatlas.org/ENSG00000146648-EGFR/cancer/colorectal+cancer',
      );
      // The antibody of the chosen tissue picture stands for tumors too, so nothing is said of it.
      expect(answer.data).not.toHaveProperty('notice');
      expect(answer.data.available).toEqual([
        {
          kind: 'cancer',
          antibody_id: 'HPA018530',
          pictures: 6,
          names: ['colorectal cancer'],
        },
        { kind: 'cancer', antibody_id: 'CAB000035', pictures: 3 },
      ]);
      expectSameContent(answer);
    });

    it('with all its pictures asked for is not offered them again', async () => {
      hasRecord('EGFR');
      hasPictures('18530/41188_A_2_3_medium.jpg', '18530/41188_A_2_4_medium.jpg');
      const answer = await show(bench, {
        gene: 'EGFR',
        kind: 'cancer',
        all_samples: true,
        limit: 2,
      });
      expect(answer.data.pictures.map(({ patient }) => patient?.patient_id)).toEqual([
        '1898',
        '1898',
      ]);
      expect(answer.data.caveats).toEqual([TUMOR_SCOPE]);
      expect(answer.data.total).toBe(6);
      expect(answer.data.next_offset).toBe(2);
    });

    it('read from one picture needs no caveat', async () => {
      hasRecord('SLC30A8');
      hasPictures('76165/166121_A_1_2_medium.jpg');
      const answer = await show(bench, {
        gene: 'SLC30A8',
        kind: 'cancer',
        names: ['carcinoid'],
      });
      expect(answer.data.pictures[0]?.patient).toMatchObject({
        patient_id: '1877',
        level: 'not_detected',
        pictures_read: 1,
      });
      expect(answer.data.caveats).toEqual([]);
      expectSameContent(answer);
    });

    it("comes with HPA's count of every patient of its cancer, pictured or not", async () => {
      // The record has pictures of three of the twelve patients. The other antibody has counts of its own.
      hasRecord('EGFR');
      hasPictures('18530/41188_A_2_3_medium.jpg');
      const answer = await show(bench, { gene: 'EGFR', kind: 'cancer' });
      expect(answer.data.pictures).toHaveLength(1);
      expect(answer.data.pictures[0]).toMatchObject({
        antibody_id: 'HPA018530',
        patient: { patient_id: '1898', level: 'low' },
        patients_by_level: { high: 0, medium: 9, low: 3, not_detected: 0, patients: 12 },
      });
      expect(answer.text).toContain(
        '**Patients of this cancer read with this antibody:** 12 · **High:** 0 · **Medium:** 9 · **Low:** 3 · **Not detected:** 0',
      );
      expectSameContent(answer);
    });

    it('has the same counts beside every picture when all are asked for by level', async () => {
      hasRecord('SLC30A8');
      hasPictures('76165/166121_A_1_3_medium.jpg', '76165/166121_A_2_3_medium.jpg');
      const answer = await show(bench, {
        gene: 'SLC30A8',
        kind: 'cancer',
        names: ['carcinoid'],
        level: 'medium',
        limit: 1,
      });
      expect(answer.data.pictures[0]?.patients_by_level).toEqual({
        high: 0,
        medium: 1,
        low: 0,
        not_detected: 3,
        patients: 4,
      });
    });

    it('can be asked for by its level', async () => {
      hasRecord('SLC30A8');
      hasPictures('76165/166121_A_1_3_medium.jpg');
      const answer = await show(bench, { gene: 'SLC30A8', kind: 'cancer', level: 'medium' });
      expect(answer.data.pictures.map(({ patient }) => patient?.patient_id)).toEqual(['2618']);
    });
  });

  describe('a level', () => {
    it('of a tissue is that of any of its cell types', async () => {
      hasRecord('SLC30A8');
      hasPictures('76165/166123_A_3_3_medium.jpg');
      const answer = await show(bench, { gene: 'SLC30A8', level: 'high' });
      expect(namesOf(answer)).toEqual(['pancreas']);
      expect(filesOf(answer)).toEqual(['166123_A_3_3_medium.jpg']);
    });

    it('that a name has no picture of is named with the levels it has', async () => {
      hasRecord('SLC30A8');
      hasPictures('76165/166123_A_3_3_medium.jpg');
      const answer = await show(bench, {
        gene: 'SLC30A8',
        names: ['liver', 'pancreas'],
        level: 'high',
      });
      expect(namesOf(answer)).toEqual(['pancreas']);
      expect(answer.data.notice).toBe(
        'HPA076165 has no tissue picture of liver at that level. Its readings there are not_detected.',
      );
      expectSameContent(answer);
    });
  });

  describe('a name', () => {
    it('the default antibody lacks is shown from the next that has it', async () => {
      hasRecord('EGFR');
      hasPictures(
        '18530/144_E9_1_blue_red_green_medium.jpg',
        '35/668_H5_1_blue_red_green_medium.jpg',
      );
      const answer = await show(bench, { gene: 'EGFR', kind: 'cell', names: ['U2OS', 'A-431'] });
      // In HPA's order, not in that of the names.
      expect(answer.data.pictures.map(({ name, antibody_id }) => [name, antibody_id])).toEqual([
        ['A-431', 'HPA018530'],
        ['U2OS', 'CAB000035'],
      ]);
      expect(answer.data.notice).toBe(
        "HPA018530, the default antibody, has no cell picture of U2OS, so CAB000035's is shown.",
      );
      expectSameContent(answer);
    });

    it('a chosen antibody lacks is left out, and the others that have it are named', async () => {
      hasRecord('EGFR');
      hasPictures('18530/144_E9_1_blue_red_green_medium.jpg');
      const answer = await show(bench, {
        gene: 'EGFR',
        kind: 'cell',
        antibody: 'hpa018530',
        names: ['U2OS', 'A-431'],
      });
      expect(namesOf(answer)).toEqual(['A-431']);
      expect(answer.data.total).toBe(1);
      expect(answer.data.notice).toBe(
        'HPA018530 has no cell picture of U2OS. CAB000035 has one: pass that in antibody, or leave antibody out.',
      );
      expectSameContent(answer);
    });

    it('HPA has no picture of is a notice, not an error', async () => {
      hasRecord('SLC30A8');
      const answer = await show(bench, { gene: 'SLC30A8', names: ['spleen'] });
      expect(answer.data).toMatchObject({ pictures: [], total: 0, unavailable: [], caveats: [] });
      expect(answer.data.notice).toBe(
        'HPA has no tissue picture of spleen for this gene. available lists the names it has.',
      );
      expect(answer.text).toContain('### Available for this gene');
      expect(answer.data.available).toEqual([
        {
          kind: 'tissue',
          antibody_id: 'HPA076165',
          pictures: 20,
          names: ['adipose tissue', 'colon', 'liver', 'pancreas', 'skin', 'soft tissue'],
        },
      ]);
      expect(answer.blocks).toEqual([]);
      expectSameContent(answer);
    });

    it.each([
      ['a dash that does not break', { gene: 'EGFR', names: ['A‑431'] }],
      ['curly quotes around the gene', { gene: '“EGFR”', names: ['A-431'] }],
      ['a list as one string', { gene: 'egfr', names: 'A 431' }],
    ])('pasted with %s finds what the plain one finds', async (_, input) => {
      hasRecord('EGFR');
      hasPictures('18530/144_E9_1_blue_red_green_medium.jpg');
      const answer = await show(bench, { ...input, kind: 'cell' });
      expect(namesOf(answer)).toEqual(['A-431']);
    });
  });

  describe('without a picture of the kind', () => {
    it('the kinds that exist are named with their numbers', async () => {
      hasRecord('EGFR');
      const answer = await show(bench, { gene: 'EGFR', kind: 'multiplex' });
      expect(answer.data).toMatchObject({ pictures: [], total: 0, available: [], caveats: [] });
      // Crops repeat a listed picture, so they are not counted.
      expect(answer.data.notice).toBe(
        'No multiplex pictures for EGFR. It has tissue (11), cancer (9), cell (10), and western_blot (1).',
      );
      expect(answer.data.other_kinds).toEqual([
        { kind: 'tissue', pictures: 11 },
        { kind: 'cancer', pictures: 9 },
        { kind: 'cell', pictures: 10 },
        { kind: 'western_blot', pictures: 1 },
      ]);
      expect(atlas.requests).toHaveLength(1);
      expectSameContent(answer);
    });

    it('nor of any other, the notice says why', async () => {
      hasRecord('OR4F5');
      const answer = await show(bench, { gene: 'OR4F5' });
      expect(answer.data).toEqual({
        symbol: 'OR4F5',
        ensembl_id: GENE_IDS.OR4F5,
        uniprot: [],
        description: 'Olfactory receptor family 4 subfamily F member 5',
        inputs: ['OR4F5'],
        kind: 'tissue',
        size: 'medium',
        pictures: [],
        total: 0,
        unavailable: [],
        available: [],
        other_kinds: [],
        caveats: [],
        notice: 'OR4F5 has no staining pictures of any kind: HPA has no antibody for it.',
        release: RELEASE_LINE,
        credit: HPA_CREDIT,
      });
      expect(answer.blocks).toEqual([]);
      expectSameContent(answer);
    });
  });

  describe('the size', () => {
    it('full gives the largest copy, one to a call, and its scale', async () => {
      hasRecord('SLC30A8');
      hasPictures('65953/2096_E4_1_blue_red_green.jpg', '65953/2116_G5_1_blue_red_green.jpg');
      const input = {
        gene: 'SLC30A8',
        kind: 'cell',
        names: ['U2OS', 'EFO-21'],
        size: 'full',
      } as const;
      const first = await show(bench, input);
      expect(first.data.pictures.map(({ scale_um_per_px }) => scale_um_per_px)).toEqual([
        0.0801276,
      ]);
      expect(filesOf(first)).toEqual(['2096_E4_1_blue_red_green.jpg']);
      // The default limit is not a mistake of the caller's, so nothing is said about it.
      expect(first.data).toMatchObject({
        total: 2,
        next_offset: 1,
        notice: 'Pictures at full size come one per call. 2 match: pass offset 1 for the next.',
      });
      expectSameContent(first);

      const last = await show(bench, { ...input, offset: 1 });
      expect(filesOf(last)).toEqual(['2116_G5_1_blue_red_green.jpg']);
      expect(last.data).not.toHaveProperty('next_offset');
      expect(last.data).not.toHaveProperty('notice');
    });

    it('medium has no scale, because how far a copy was shrunk is not known', async () => {
      hasRecord('SLC30A8');
      hasPictures('65953/2116_G5_1_blue_red_green_medium.jpg');
      const answer = await show(bench, { gene: 'SLC30A8', kind: 'cell', names: ['U2OS'] });
      expect(answer.data.pictures).toHaveLength(1);
      expect(answer.data.pictures[0]).not.toHaveProperty('scale_um_per_px');
      expectSameContent(answer);
    });

    it('full of a crop is the crop, with a way to the whole picture', async () => {
      hasRecord('SLC30A8');
      hasPictures('76165/166123_A_7_4_rna_selected.jpg');
      const answer = await show(bench, { gene: 'SLC30A8', size: 'full' });
      expect(answer.data.pictures.map(({ view }) => view)).toEqual(['crop']);
      expect(answer.data.pictures[0]).not.toHaveProperty('scale_um_per_px');
      expect(answer.data.notice).toBe(
        'A crop has no larger copy. For a whole picture at full size, pass its name in names. Pictures at full size come one per call. 4 match: pass offset 1 for the next.',
      );
    });

    it('of the crops HPA chose of cells is one to a call', async () => {
      hasRecord('EGFR');
      hasPictures('18530/144_E9_2_selected.jpg');
      const answer = await show(bench, { gene: 'EGFR', kind: 'cell' });
      expect(answer.data.pictures.map(({ name, view }) => [name, view])).toEqual([
        ['A-431', 'crop'],
      ]);
      expect(answer.data).toMatchObject({
        total: 3,
        next_offset: 1,
        notice:
          "HPA's representative cell pictures have one size and come one per call. To get smaller ones, several per call, pass cell lines in names. 3 match: pass offset 1 for the next.",
      });
      expectSameContent(answer);
    });
  });

  describe('a channel', () => {
    it('of cells is shown alone, by its color or by what it marks', async () => {
      hasRecord('SLC30A8');
      hasPictures('65953/2116_G5_1_green_medium.jpg');
      for (const channel of ['green', 'Target proteins']) {
        const answer = await show(bench, {
          gene: 'SLC30A8',
          kind: 'cell',
          names: ['U2OS'],
          channel,
        });
        expect(filesOf(answer), channel).toEqual(['2116_G5_1_green_medium.jpg']);
        expect(answer.data.pictures[0]?.channels).toEqual([
          { color: 'green', marks: 'Target protein' },
        ]);
        expectSameContent(answer);
      }
    });

    it('of a multiplex panel is the whole sample in one color', async () => {
      hasRecord('SLC30A8');
      hasPictures('ih_multiplex/76165/20467532_2C_6.jpg');
      const answer = await show(bench, {
        gene: 'SLC30A8',
        kind: 'multiplex',
        channel: 'beta cell',
        limit: 8,
      });
      expect(answer.data.pictures[0]).toMatchObject({
        view: 'whole',
        channels: [{ color: 'magenta', marks: 'beta cells' }],
        patient: { patient_id: '2557' },
      });
      expect(answer.data.notice).toBe(
        'limit was 8; this tool returns at most 1 picture of this size per call. If the answer has a next_offset, pass it to continue. HPA has whole multiplex samples at full size only, so they come one per call.',
      );
      expectSameContent(answer);
    });

    it('is offered when a whole multiplex sample shows the antibody alone', async () => {
      hasRecord('SLC30A8');
      hasPictures('ih_multiplex/76165/20467532_1C_3.jpg');
      const answer = await show(bench, {
        gene: 'SLC30A8',
        kind: 'multiplex',
        all_samples: true,
      });
      expect(answer.data.pictures[0]?.channels).toEqual([{ color: 'green', marks: 'Antibody' }]);
      expect(answer.data.total).toBe(6);
      expect(answer.data.notice).toBe(
        'HPA has no file of a whole multiplex sample with all its colors, so the antibody is shown alone. Pass channel for a cell type. HPA has whole multiplex samples at full size only, so they come one per call. 6 match: pass offset 1 for the next.',
      );
    });
  });

  describe('a page', () => {
    const allPancreas = { gene: 'SLC30A8', names: ['pancreas'], all_samples: true } as const;
    const files = ['166123_A_3_3', '166123_A_1_3', '166123_A_2_3'];

    it('goes on where the last one ended, and the last says nothing of another', async () => {
      hasRecord('SLC30A8');
      hasPictures(...files.map((file) => `76165/${file}_medium.jpg`));
      const first = await show(bench, { ...allPancreas, limit: 2 });
      expect(first.data).toMatchObject({ total: 3, next_offset: 2 });
      expect(first.text).toContain('**Next offset:** 2');
      const second = await show(bench, { ...allPancreas, limit: 2, offset: 2 });
      expect(second.data.total).toBe(3);
      expect(second.data).not.toHaveProperty('next_offset');
      expect([...filesOf(first), ...filesOf(second)]).toEqual(
        files.map((file) => `${file}_medium.jpg`),
      );
      // The record is kept from the first call.
      expect(atlas.urls.filter((url) => url === recordUrl('SLC30A8'))).toHaveLength(1);
    });

    it('past the end has no picture, and says how many there are', async () => {
      hasRecord('SLC30A8');
      const answer = await show(bench, { ...allPancreas, offset: 3 });
      expect(answer.data).toMatchObject({
        pictures: [],
        total: 3,
        caveats: [],
        notice: 'offset 3 is past the end: the total is 3.',
      });
      expect(answer.data).not.toHaveProperty('next_offset');
      expect(asked()).toEqual([]);
      expectSameContent(answer);
    });

    it('holds eight pictures at most, and says when it was lowered to that', async () => {
      hasRecord('SLC30A8');
      const eight = [
        '166123_B_3_7',
        '166123_B_1_7',
        '166123_B_2_7',
        '166123_A_8_3',
        '166123_A_9_3',
        '166123_A_8_4',
        '166123_A_9_4',
        '166123_A_7_4',
      ];
      hasPictures(...eight.map((file) => `76165/${file}_medium.jpg`));
      const input = { gene: 'SLC30A8', all_samples: true } as const;
      const atCap = await show(bench, { ...input, limit: 8 });
      expect(atCap.data.pictures).toHaveLength(8);
      expect(atCap.data).toMatchObject({ total: 20, next_offset: 8 });
      expect(atCap.data).not.toHaveProperty('notice');
      expectSameContent(atCap);
      const over = await show(bench, { ...input, limit: 9 });
      expect(filesOf(over)).toEqual(eight.map((file) => `${file}_medium.jpg`));
      expect(over.data.notice).toBe(
        'limit was 9; this tool returns at most 8 pictures per call. If the answer has a next_offset, pass it to continue.',
      );
    });
  });

  describe('a picture that can not be shown', () => {
    const three = { gene: 'SLC30A8', names: ['colon', 'liver', 'pancreas'] } as const;
    const COLON = '76165/166123_A_8_3_medium.jpg';
    const LIVER = '76165/166123_A_8_4_medium.jpg';
    const PANCREAS = '76165/166123_A_3_3_medium.jpg';
    const oneMissing = '1 of 3 pictures on this page could not be shown: see unavailable.';

    it('because HPA fails costs only itself, and can be asked for again', async () => {
      hasRecord('SLC30A8');
      hasPictures(COLON, PANCREAS);
      atlas.on(`${IMAGES}${LIVER}`, fails(503));
      const answer = await show(bench, three);
      expect(namesOf(answer)).toEqual(['colon', 'pancreas']);
      expect(answer.data.unavailable).toEqual([
        {
          name: 'liver',
          image_url: `${IMAGES}76165/166123_A_8_4.jpg`,
          reason: 'upstream_unavailable',
          retry_with: { offset: 1, limit: 1 },
        },
      ]);
      expect(answer.data.total).toBe(3);
      expect(answer.data.notice).toBe(oneMissing);
      expectSameContent(answer);

      atlas.on(`${IMAGES}${LIVER}`, sends(jpeg(9)));
      const again = await show(bench, { ...three, ...answer.data.unavailable[0]?.retry_with });
      expect(namesOf(again)).toEqual(['liver']);
    });

    it('on a later page is asked for again by its place among all of them', async () => {
      hasRecord('SLC30A8');
      hasPictures(LIVER);
      atlas.on(`${IMAGES}${PANCREAS}`, fails(503));
      const { data } = await show(bench, { ...three, offset: 1 });
      expect(data.unavailable).toMatchObject([
        { name: 'pancreas', retry_with: { offset: 2, limit: 1 } },
      ]);
    });

    it('because there is no medium copy is offered at full size', async () => {
      hasRecord('SLC30A8');
      hasPictures(COLON, PANCREAS, '76165/166123_A_8_4.jpg');
      atlas.on(`${IMAGES}${LIVER}`, fails(404));
      const answer = await show(bench, three);
      expect(answer.data.unavailable).toEqual([
        {
          name: 'liver',
          image_url: `${IMAGES}${LIVER}`,
          reason: 'no_medium_copy',
          retry_with: { size: 'full', offset: 1 },
        },
      ]);
      expect(answer.data.notice).toBe(oneMissing);
      expectSameContent(answer);

      const again = await show(bench, { ...three, ...answer.data.unavailable[0]?.retry_with });
      expect(filesOf(again)).toEqual(['166123_A_8_4.jpg']);
    });

    it('in a medium copy is shown in full when it is the only one of its page', async () => {
      hasRecord('SLC30A8');
      const url = '65953/2116_G5_1_blue_red_green';
      hasPictures(`${url}.jpg`);
      atlas.on(`${IMAGES}${url}_medium.jpg`, fails(404));
      const answer = await show(bench, { gene: 'SLC30A8', kind: 'cell', names: ['U2OS'] });
      expect(asked()).toEqual([`${url}_medium.jpg`, `${url}.jpg`]);
      expect(answer.data.unavailable).toEqual([]);
      expect(answer.data.notice).toBe(
        'HPA has no medium copy of this picture, so the full one is shown.',
      );
      // It is a full copy, whatever was asked for, so its scale is known.
      expect(answer.data.pictures[0]?.scale_um_per_px).toBe(0.0801276);
      expectSameContent(answer);
    });

    it('in any copy is missing, and there is nothing to ask for again', async () => {
      hasRecord('SLC30A8')
        .on(`${IMAGES}${LIVER}`, fails(404))
        .on(`${IMAGES}76165/166123_A_8_4.jpg`, fails(404));
      const answer = await show(bench, { gene: 'SLC30A8', names: ['liver'] });
      expect(answer.data).toMatchObject({ pictures: [], total: 1, caveats: [] });
      expect(answer.data.unavailable).toEqual([
        { name: 'liver', image_url: `${IMAGES}76165/166123_A_8_4.jpg`, reason: 'missing' },
      ]);
      expect(answer.data.notice).toBe(
        '1 of 1 picture on this page could not be shown: see unavailable.',
      );
      expect(answer.blocks).toEqual([]);
      expectSameContent(answer);
    });

    it.each([
      ['another kind of file', sends('GIF89a')],
      ['a web page', sends('<!DOCTYPE html><html></html>')],
    ])('because it is %s is not sent on as one', async (_, reply) => {
      hasRecord('SLC30A8');
      hasPictures(COLON, PANCREAS);
      atlas.on(`${IMAGES}${LIVER}`, reply);
      const answer = await show(bench, three);
      expect(namesOf(answer)).toEqual(['colon', 'pancreas']);
      expect(answer.data.unavailable).toEqual([
        { name: 'liver', image_url: `${IMAGES}${LIVER}`, reason: 'not_an_image' },
      ]);
      expectSameContent(answer);
    });

    it('because its address is on another host is never asked for', async () => {
      const elsewhere = 'https://images.example.org/76165/166123_A_8_4.jpg';
      hasRecord(
        'SLC30A8',
        geneRecordXml('SLC30A8').replace(`${IMAGES}76165/166123_A_8_4.jpg`, elsewhere),
      );
      hasPictures(COLON, PANCREAS);
      const answer = await show(bench, three);
      expect(answer.data.unavailable).toEqual([
        { name: 'liver', image_url: elsewhere, reason: 'other_host' },
      ]);
      expect(asked()).toEqual([COLON, PANCREAS]);
      expect(atlas.unanswered).toEqual([]);
      expectSameContent(answer);
    });

    it('in the time of the call leaves the ones that came', async () => {
      atlas.on(recordUrl('SLC30A8'), delayed(10_000, sendsXml(geneRecordXml('SLC30A8'))));
      hasPictures(COLON, LIVER);
      atlas.on(`${IMAGES}${PANCREAS}`, hangs);
      const answer = await show(bench, three);
      expect(namesOf(answer)).toEqual(['colon', 'liver']);
      expect(answer.data.unavailable).toMatchObject([
        { name: 'pancreas', reason: 'deadline_exceeded', retry_with: { offset: 2, limit: 1 } },
      ]);
      expectSameContent(answer);
    });
  });

  describe('a mistake in the input', () => {
    it.each([
      [
        'an unknown gene',
        { gene: 'XIST' },
        JsonRpcErrorCode.NotFound,
        'gene_not_found',
        'Pass the gene symbol if you know it, or find the gene with query in hpa_search_genes and pass its Ensembl ID. HPA holds protein-coding genes only.',
        'XIST',
      ],
      [
        'a name of several genes',
        { gene: 'p21' },
        JsonRpcErrorCode.ValidationError,
        'gene_ambiguous',
        'Repeat the call with one of the Ensembl IDs listed in this error.',
        'ENSG00000124762',
      ],
      [
        'a level for cells',
        { gene: 'SLC30A8', kind: 'cell', level: 'high' },
        JsonRpcErrorCode.ValidationError,
        'option_not_for_kind',
        'Remove the option named in this error, or change kind, and repeat the call.',
        'level is for kind tissue and cancer',
      ],
      [
        'a channel for tissue',
        { gene: 'SLC30A8', channel: 'green' },
        JsonRpcErrorCode.ValidationError,
        'option_not_for_kind',
        'Remove the option named in this error, or change kind, and repeat the call.',
        'channel is for kind cell and multiplex',
      ],
      [
        'names for a blot',
        { gene: 'EGFR', kind: 'western_blot', names: ['liver'] },
        JsonRpcErrorCode.ValidationError,
        'option_not_for_kind',
        'Remove the option named in this error, or change kind, and repeat the call.',
        'Choose a blot with antibody.',
      ],
      [
        'an unknown tissue',
        { gene: 'SLC30A8', names: ['pancreas', 'pancraes'] },
        JsonRpcErrorCode.ValidationError,
        'unknown_name',
        'Call hpa_list_reference with the topic named in this error, pass one of its values, and repeat the call.',
        'topic tissues',
      ],
      [
        'a label of another dataset for a tumor',
        { gene: 'SLC30A8', kind: 'cancer', names: ['Kidney Chromophobe'] },
        JsonRpcErrorCode.ValidationError,
        'unknown_name',
        'Call hpa_list_reference with the topic named in this error, pass one of its values, and repeat the call.',
        "HPA's tumor pictures are under `renal cancer`",
      ],
    ])('is %s, found before HPA is asked', async (_, input, code, reason, recovery, part) => {
      const failure = await bench.fail(input);
      expect(failure).toMatchObject({ code, reason, recovery });
      expect(failure.text).toContain(part);
      expect(failure.text).toContain(recovery);
      expect(atlas.requests).toEqual([]);
    });

    it('is an antibody without pictures of the kind, and names the ones that have some', async () => {
      hasRecord('EGFR');
      const failure = await bench.fail({ gene: 'EGFR', kind: 'cell', antibody: 'HPA076165' });
      expect(failure).toMatchObject({
        code: JsonRpcErrorCode.NotFound,
        reason: 'antibody_not_found',
        recovery: 'Repeat the call without antibody, or with one listed in this error.',
      });
      expect(failure.text).toContain('Antibodies with one: HPA018530 and CAB000035.');
    });

    it('is a channel no picture has, and names the ones there are', async () => {
      hasRecord('SLC30A8');
      const failure = await bench.fail({ gene: 'SLC30A8', kind: 'cell', channel: 'purple' });
      expect(failure).toMatchObject({
        code: JsonRpcErrorCode.NotFound,
        reason: 'channel_not_found',
        recovery: 'Repeat the call with a channel listed in this error, or without channel.',
      });
      expect(failure.text).toContain(
        'Nucleus (blue), Microtubules (red), Target protein (green), and ER (yellow)',
      );
    });

    it('is a blank gene, a long list, or a number out of range', async () => {
      for (const input of [
        {},
        { gene: ' ' },
        { gene: 'EGFR', names: Array.from({ length: 21 }, (_, index) => `tissue ${index}`) },
        { gene: 'EGFR', limit: 0 },
        { gene: 'EGFR', offset: -1 },
        { gene: 'EGFR', kind: 'mouse' },
        { gene: 'EGFR', size: 'huge' },
      ]) {
        expect((await bench.fail(input)).code, JSON.stringify(input)).toBe(
          JsonRpcErrorCode.InvalidParams,
        );
      }
    });

    it('is not a blank option, which is unset', async () => {
      hasRecord('EGFR');
      hasPictures('18530/144_E9_2_selected.jpg');
      const answer = await show(bench, {
        gene: 'EGFR',
        kind: 'Cell' as never,
        names: ['', ' '],
        antibody: ' ',
        level: '' as never,
        channel: '',
        limit: '' as never,
      });
      expect(answer.data.total).toBe(3);
    });

    it('never splits comma or semicolon lists and resolves comma-containing descriptions', async () => {
      for (const multi of ['EGFR, KRAS', 'EGFR; KRAS']) {
        const failure = await bench.fail({ gene: multi });
        expect(failure).toMatchObject({
          code: JsonRpcErrorCode.NotFound,
          reason: 'gene_not_found',
        });
      }
      expect(atlas.requests).toEqual([]);

      atlas.on(
        'https://www.proteinatlas.org/ENSG00000181143.xml',
        sendsXml(geneRecordXml('OR4F5')),
      );
      const answer = await show(bench, { gene: 'Mucin 16, cell surface associated' });
      expect(answer.data).toMatchObject({
        symbol: 'MUC16',
        ensembl_id: 'ENSG00000181143',
        inputs: ['Mucin 16, cell surface associated'],
      });
    });

    it('shows UniProt accessions on gene_ambiguous and notes indistinguishable records without claiming multi-ID calls', async () => {
      const matr3 = await bench.fail({ gene: 'MATR3' });
      expect(matr3).toMatchObject({
        code: JsonRpcErrorCode.ValidationError,
        reason: 'gene_ambiguous',
        message:
          '"MATR3" names 2 genes: MATR3 (ENSG00000015479, UniProt P43243), MATR3 (ENSG00000280987).',
      });
      expect(matr3.data.matches).toEqual([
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
      ]);

      const tbce = await bench.fail({ gene: 'TBCE' });
      expect(tbce).toMatchObject({
        code: JsonRpcErrorCode.ValidationError,
        reason: 'gene_ambiguous',
        message:
          '"TBCE" names 2 genes: TBCE (ENSG00000284770, UniProt Q15813), TBCE (ENSG00000285053, UniProt Q15813). HPA does not tell these records apart.',
      });
      expect(tbce.text).not.toContain('in one call');
      expect(tbce.text).not.toContain('both Ensembl IDs');
      expect(atlas.requests).toEqual([]);
    });
  });

  describe('a failure of the whole call', () => {
    const one = { gene: 'SLC30A8', names: ['liver'] };
    const LIVER = `${IMAGES}76165/166123_A_8_4_medium.jpg`;
    it.each([
      [
        'an outage',
        fails(503),
        JsonRpcErrorCode.ServiceUnavailable,
        'upstream_unavailable',
        'Wait a minute and repeat this same call. If it fails again, tell the user that the Human Protein Atlas is not answering.',
      ],
      [
        'a limit on requests',
        fails(429, { 'retry-after': '90' }),
        JsonRpcErrorCode.RateLimited,
        'upstream_busy',
        'Wait the seconds in retryAfter, then repeat this same call, with fewer pictures if it happens again.',
      ],
      [
        'silence',
        hangs,
        JsonRpcErrorCode.Timeout,
        'deadline_exceeded',
        'Repeat this same call. Parts already read are kept, so it continues from there; ask for fewer pictures if it happens again.',
      ],
    ])('is %s in place of the record', async (_, reply, code, reason, recovery) => {
      atlas.on(recordUrl('SLC30A8'), reply);
      const failure = await bench.fail(one);
      expect(failure).toMatchObject({ code, reason, recovery });
      expect(failure.text).toContain(recovery);
    });

    it.each([
      ['an outage', fails(503), 'upstream_unavailable'],
      ['a limit on requests', fails(429, { 'retry-after': '90' }), 'upstream_busy'],
      // Three attempts of 15 seconds each fit in the call.
      ['silence', hangs, 'upstream_unavailable'],
    ])('is %s in place of every picture', async (_, reply, reason) => {
      hasRecord('SLC30A8').on(LIVER, reply);
      expect(await bench.fail(one)).toMatchObject({ reason });
    });

    it('is a record in another form', async () => {
      hasRecord('SLC30A8', '<proteinAtlas><other/></proteinAtlas>');
      expect(await bench.fail(one)).toMatchObject({
        code: JsonRpcErrorCode.SerializationError,
        reason: 'upstream_changed',
        recovery:
          'Tell the user to check for a newer version of this server. hpa_list_reference with topic data_status shows the release in use.',
      });
    });

    it('is a gene that HPA no longer holds', async () => {
      atlas.on(recordUrl('SLC30A8'), sends(UNKNOWN_GENE_TEXT, { status: 404 }));
      expect(await bench.fail(one)).toMatchObject({
        code: JsonRpcErrorCode.NotFound,
        reason: 'gene_not_found',
      });
    });

    it('is the cancellation when the caller leaves', async () => {
      hasRecord('SLC30A8').on(LIVER, hangs);
      const caller = new AbortController();
      const call = bench.start(one, { signal: caller.signal });
      await until(() => atlas.requests.length > 0);
      caller.abort(new Error('The user pressed stop.'));
      expect(await settle(call)).toMatchObject({
        code: JsonRpcErrorCode.RequestCancelled,
        message: 'The user pressed stop.',
      });
    });
  });

  it('are chosen again when HPA moves to another release during the call', async () => {
    const older = geneRecordXml('SLC30A8');
    // The new release has read the first liver sample as another donor's.
    const newer = older.replaceAll('76165/166123_A_8_4.jpg', '76165/170000_A_8_4.jpg');
    atlas.on(recordUrl('SLC30A8'), sendsXml(older), sendsXml(newer));
    hasPictures('76165/166123_A_8_4_medium.jpg', '76165/170000_A_8_4_medium.jpg');
    bench.publish(SAVED_RELEASE);
    const answer = answered(
      await finishOnNewRelease(
        atlas,
        SAVED_RELEASE.version,
        bench.start({ gene: 'SLC30A8', names: ['liver'], limit: 20 }),
      ),
    ) as ToolAnswer<ImagesTool>;
    expect(answer.data.pictures.map(({ image_url, page_url }) => [image_url, page_url])).toEqual([
      [
        `${IMAGES}76165/170000_A_8_4_medium.jpg`,
        'https://v27.proteinatlas.org/ENSG00000164756-SLC30A8/tissue/liver',
      ],
    ]);
    expect(answer.data.release).toBe('27.0, 2027-05-05');
    expect(answer.data.credit).toContain('v27.proteinatlas.org');
    const { notice = '' } = answer.data;
    expect(notice.split('moved to release 27.0 during this call')).toHaveLength(2);
    expect(notice.split('limit was 20')).toHaveLength(2);
    for (const label of ['**Notice:**', '**Credit:**']) {
      expect(answer.text.split(label), label).toHaveLength(2);
    }
  });
});

describe('hpa_get_images with limits that are not lowered', () => {
  const bench = useTool(load, { env: { HPA_CLAMP_LIMITS: 'false' } });
  const refusal = {
    code: JsonRpcErrorCode.ValidationError,
    reason: 'limit_too_large',
    recovery:
      'Repeat the call with limit at or below the cap named in this error, then continue with offset.',
  };

  it('refuses a limit over the cap', async () => {
    bench.atlas.on(recordUrl('SLC30A8'), sendsXml(geneRecordXml('SLC30A8')));
    expect(await bench.fail({ gene: 'SLC30A8', all_samples: true, limit: 9 })).toMatchObject({
      ...refusal,
      message: 'limit was 9, and this tool returns at most 8 pictures per call.',
    });
    expect(await bench.fail({ gene: 'SLC30A8', size: 'full', limit: 2 })).toMatchObject({
      ...refusal,
      message: 'limit was 2, and this tool returns at most 1 picture of this size per call.',
    });
  });

  it('takes the default where a call shows one picture', async () => {
    bench.atlas
      .on(recordUrl('SLC30A8'), sendsXml(geneRecordXml('SLC30A8')))
      .on(`${IMAGES}76165/166123_A_7_4_rna_selected.jpg`, sends(jpeg(1)));
    const answer = await show(bench, { gene: 'SLC30A8', size: 'full', limit: 4 });
    expect(answer.data.pictures).toHaveLength(1);
    expect(answer.data.next_offset).toBe(1);
    expect(answer.data.notice).not.toContain('limit');
  });
});
