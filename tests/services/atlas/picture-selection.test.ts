/**
 * @fileoverview Tests for choosing pictures from a gene's record: which antibody, which
 * sample, which color, and what a request asked for that has none.
 * @module tests/services/atlas/picture-selection.test
 */

import { describe, expect, it } from 'vitest';
import { type PictureRequest, selectPictures } from '@/services/atlas/picture-selection.js';
import { parseGeneRecord } from '@/services/atlas/record-parser.js';
import type { PictureRef } from '@/services/atlas/types.js';
import { geneRecordXml } from '../../helpers/fixtures.js';

const picturesOf = (gene: Parameters<typeof geneRecordXml>[0]) =>
  parseGeneRecord(geneRecordXml(gene), (name) => name.toLowerCase()).pictures;

const EGFR = picturesOf('EGFR');
const SLC30A8 = picturesOf('SLC30A8');
const TP53 = picturesOf('TP53');

/** The end of the address of each picture, or of its one color. */
const filesOf = (pictures: readonly PictureRef[], request: PictureRequest) =>
  selectPictures(pictures, request).chosen.map(({ channel, picture }) =>
    (channel?.url ?? picture.url).split('/').at(-1),
  );

describe('without a name', () => {
  it('the pictures HPA chose for the gene stand for it, not those of another antibody', () => {
    // CAB000035 has a chosen picture of placenta too.
    expect(filesOf(EGFR, { kind: 'tissue' })).toEqual([
      '41191_A_7_4_rna_selected.jpg',
      '41191_A_1_7_rna_selected.jpg',
      'ihc_selected.jpg',
    ]);
  });

  it('an antibody that was asked for gives its own', () => {
    expect(filesOf(EGFR, { kind: 'tissue', antibody: 'cab 000035' })).toEqual([
      '895_A_2_7_selected.jpg',
    ]);
  });

  it('every sample of the antibody is given, crops left out', () => {
    const { antibodyId, chosen } = selectPictures(EGFR, { kind: 'tissue', allSamples: true });
    expect(antibodyId).toBe('HPA018530');
    expect(chosen).toHaveLength(7);
    expect(chosen.every(({ picture }) => picture.view === 'whole')).toBe(true);
  });

  it('a blot is given for every antibody, so that a failed one does not stand for the gene', () => {
    const [blot] = EGFR.filter(({ kind }) => kind === 'western_blot');
    if (!blot) throw new Error('The record has no blot.');
    const blotOf = (id: string): PictureRef => ({ ...blot, antibodyId: id, name: id, url: id });
    const pictures = [blotOf('HPA2'), blotOf('CAB1'), blotOf('HPA3')];
    expect(filesOf(pictures, { kind: 'western_blot' })).toEqual(['HPA2', 'CAB1', 'HPA3']);
    expect(filesOf(pictures, { kind: 'western_blot', antibody: 'CAB1' })).toEqual(['CAB1']);
  });

  it('a kind the gene has no picture of has no antibody either', () => {
    expect(selectPictures(EGFR, { kind: 'multiplex' })).toEqual({
      chosen: [],
      leftOut: [],
      substitutes: [],
    });
  });
});

describe('a name', () => {
  it('gives the first sample, and HPA keeps the order', () => {
    expect(filesOf(EGFR, { kind: 'tissue', names: ['placenta', 'duodenum'] })).toEqual([
      '41191_A_7_2.jpg',
      '41191_A_2_7.jpg',
    ]);
  });

  it('is matched whatever its capitals and dashes', () => {
    expect(filesOf(EGFR, { kind: 'cell', names: ['a431'] })).toEqual([
      '144_E9_1_blue_red_green.jpg',
    ]);
  });

  it('that no antibody has is left out, with nowhere to find it', () => {
    expect(selectPictures(EGFR, { kind: 'tissue', names: ['spleen'] })).toEqual({
      antibodyId: 'HPA018530',
      chosen: [],
      leftOut: [{ antibodyId: 'HPA018530', name: 'spleen', why: 'no_picture', elsewhere: [] }],
      substitutes: [],
    });
  });

  it('that only others have comes from the first of them, whole samples and all', () => {
    const [field] = EGFR.filter(({ name }) => name === 'U2OS');
    if (!field) throw new Error('The record has no U2OS.');
    const third = { ...field, antibodyId: 'HPA000001', url: `${field.url}?third` };
    const pictures = [...EGFR, third];
    const answer = selectPictures(pictures, { kind: 'cell', names: ['U2OS'], allSamples: true });
    expect(answer.substitutes).toEqual([{ name: 'U2OS', antibodyId: 'CAB000035' }]);
    expect(answer.chosen.map(({ picture }) => picture.antibodyId)).toEqual([
      'CAB000035',
      'CAB000035',
    ]);
    const chosen = selectPictures(pictures, {
      kind: 'cell',
      names: ['U2OS'],
      antibody: 'HPA018530',
    });
    expect(chosen.substitutes).toEqual([]);
    expect(chosen.leftOut).toEqual([
      {
        antibodyId: 'HPA018530',
        name: 'U2OS',
        why: 'no_picture',
        elsewhere: ['CAB000035', 'HPA000001'],
      },
    ]);
  });
});

describe('a level', () => {
  it('is looked for in the samples, not in the pictures HPA chose', () => {
    expect(filesOf(EGFR, { kind: 'tissue', level: 'low' })).toEqual(['41191_A_8_4.jpg']);
  });

  it('that no picture has leaves the levels there are, strongest first', () => {
    expect(selectPictures(TP53, { kind: 'tissue', names: ['colon'], level: 'high' })).toMatchObject(
      {
        chosen: [],
        leftOut: [{ name: 'colon', why: 'level', levels: ['medium', 'not_detected'] }],
      },
    );
  });
});

describe('a channel', () => {
  it('that two panels have is given from both, in the color each has it in', () => {
    const { chosen } = selectPictures(TP53, {
      kind: 'multiplex',
      names: ['testis'],
      channel: 'Spermatocytes-1',
    });
    expect(chosen.map(({ channel, picture }) => [picture.panel, channel?.color])).toEqual([
      ['Spermatogonia', 'red'],
      ['Spermatocytes', 'yellow'],
    ]);
  });

  it('of a crop is that of the whole picture it was cut from, with its scale', () => {
    const [chosen] = selectPictures(SLC30A8, { kind: 'cell', channel: 'blue' }).chosen;
    expect(chosen?.picture).toMatchObject({ name: 'U2OS', view: 'whole', scaleUmPerPx: 0.0801276 });
    expect(chosen?.channel?.url).toMatch(/\/2116_G5_2_blue\.jpg$/);
  });

  it('that some pictures lack leaves the others', () => {
    const answer = selectPictures(TP53, { kind: 'multiplex', channel: 'spermatogonia 4' });
    expect(answer.chosen.map(({ picture }) => picture.panel)).toEqual(['Spermatogonia']);
    expect(answer.leftOut).toEqual([]);
  });

  it('that no picture has is an error with the ones there are', () => {
    const select = () =>
      selectPictures(SLC30A8, { kind: 'multiplex', names: ['pancreas'], channel: 'acinar cells' });
    expect(select).toThrow('None of these pictures has the channel "acinar cells".');
    expect(select).toThrow(
      expect.objectContaining({
        data: expect.objectContaining({
          reason: 'channel_not_found',
          channels: expect.arrayContaining([{ color: 'magenta', marks: 'beta cells' }]),
        }),
      }),
    );
  });
});
