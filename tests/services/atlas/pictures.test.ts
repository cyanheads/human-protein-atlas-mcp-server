/**
 * @fileoverview Tests for downloading a picture: which copy is asked for, and what is
 * said when HPA has none.
 * @module tests/services/atlas/pictures.test
 */

import { beforeEach, describe, expect, it } from 'vitest';
import type { PictureRef } from '@/services/atlas/types.js';
import { settle, settleError } from '../../helpers/clock.js';
import { fails, importFresh, sends, useFakeAtlas } from '../../helpers/fake-atlas.js';
import { GENE_IDS, geneRecordXml, NOT_FOUND_PAGE, PICTURES } from '../../helpers/fixtures.js';
import { createScope } from '../../helpers/request-scope.js';

const IMAGES = 'https://images.proteinatlas.org/';
const { multiplexCrop: JPEG } = PICTURES;

const atlas = useFakeAtlas();
let fetchPicture: typeof import('@/services/atlas/pictures.js').fetchPicture;
let readGeneRecord: typeof import('@/services/atlas/gene-record.js').readGeneRecord;

beforeEach(async () => {
  ({ fetchPicture } = await importFresh(() => import('@/services/atlas/pictures.js')));
  ({ readGeneRecord } = await import('@/services/atlas/gene-record.js'));
});

/** A picture as a gene's record lists it. */
async function pictureOf(gene: 'EGFR' | 'SLC30A8', url: string): Promise<PictureRef> {
  atlas.on(`https://www.proteinatlas.org/${GENE_IDS[gene]}.xml`, sends(geneRecordXml(gene)));
  const { pictures } = await settle(readGeneRecord(createScope(), GENE_IDS[gene]));
  atlas.requests.length = 0;
  const picture = pictures.find((candidate) => candidate.url === url);
  if (!picture) throw new Error(`No picture at ${url}.`);
  return picture;
}

const TISSUE = `${IMAGES}76165/166123_A_2_3.jpg`;
const TISSUE_MEDIUM = `${IMAGES}76165/166123_A_2_3_medium.jpg`;
const TUMOR = `${IMAGES}76165/166121_A_1_3.jpg`;
const FIELD = `${IMAGES}65953/2116_G5_2_blue_red_green.jpg`;
const CELL_CROP = `${IMAGES}65953/2116_G5_2_selected.jpg`;
const PANEL = `${IMAGES}ih_multiplex/76165/20467532_2C`;

describe('a picture that is there', () => {
  it.each<[what: string, listed: string, asked: string]>([
    ['normal tissue', TISSUE, TISSUE_MEDIUM],
    ['a tumor', TUMOR, `${IMAGES}76165/166121_A_1_3_medium.jpg`],
    ['cells', FIELD, `${IMAGES}65953/2116_G5_2_blue_red_green_medium.jpg`],
  ])('comes as the medium copy of %s', async (_what, listed, asked) => {
    const picture = await pictureOf('SLC30A8', listed);
    atlas.on(asked, sends(JPEG));
    await expect(settle(fetchPicture(createScope(), picture, 'medium'))).resolves.toEqual({
      kind: 'served',
      bytes: JPEG,
      mimeType: 'image/jpeg',
      size: 'medium',
      url: asked,
    });
    expect(atlas.urls).toEqual([asked]);
  });

  it.each<[what: string, 'EGFR' | 'SLC30A8', url: string]>([
    ['a crop of tissue', 'SLC30A8', `${IMAGES}76165/166123_A_2_3_rna_selected.jpg`],
    ['a crop of cells', 'SLC30A8', CELL_CROP],
    ['a multiplex crop', 'SLC30A8', `${PANEL}_3_6_3986_200x200.jpg`],
    ['a multiplex sample', 'SLC30A8', `${PANEL}_3.jpg`],
    ['a blot', 'EGFR', 'https://www.proteinatlas.org/images_western_blot/35.jpg'],
  ])('comes as the only copy of %s', async (_what, gene, url) => {
    const picture = await pictureOf(gene, url);
    atlas.on(url, sends(JPEG));
    await expect(settle(fetchPicture(createScope(), picture, 'medium'))).resolves.toMatchObject({
      kind: 'served',
      size: 'full',
      url,
    });
    expect(atlas.urls).toEqual([url]);
  });

  it('comes as the full copy when that was asked for', async () => {
    const picture = await pictureOf('SLC30A8', TISSUE);
    atlas.on(TISSUE, sends(JPEG));
    await expect(settle(fetchPicture(createScope(), picture, 'full'))).resolves.toMatchObject({
      kind: 'served',
      size: 'full',
      url: TISSUE,
    });
  });

  it.each<[what: string, listed: string, color: string, asked: string, size: string]>([
    ['cells', FIELD, 'green', `${IMAGES}65953/2116_G5_2_green_medium.jpg`, 'medium'],
    [
      'a crop of cells',
      CELL_CROP,
      'yellow',
      `${IMAGES}65953/2116_G5_2_yellow_medium.jpg`,
      'medium',
    ],
    ['a multiplex crop', `${PANEL}_3_6_3986_200x200.jpg`, 'magenta', `${PANEL}_6.jpg`, 'full'],
  ])('comes in one color of %s', async (_what, listed, color, asked, size) => {
    const picture = await pictureOf('SLC30A8', listed);
    const file = picture.channelFiles?.find((channel) => channel.color === color);
    atlas.on(asked, sends(PICTURES.cellMedium));
    await expect(
      settle(fetchPicture(createScope(), picture, 'medium', file)),
    ).resolves.toMatchObject({ kind: 'served', size, url: asked, bytes: PICTURES.cellMedium });
  });

  it('is named by its content, not by its address', async () => {
    const picture = await pictureOf('SLC30A8', TISSUE);
    atlas.on(TISSUE, sends(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])));
    await expect(settle(fetchPicture(createScope(), picture, 'full'))).resolves.toMatchObject({
      mimeType: 'image/png',
    });
  });
});

describe('a picture that is not there', () => {
  it.each<['full' | 'medium', url: string, reason: string]>([
    ['medium', TISSUE_MEDIUM, 'no_medium_copy'],
    ['full', TISSUE, 'missing'],
  ])('is a result when the %s copy is missing', async (size, url, reason) => {
    const picture = await pictureOf('SLC30A8', TISSUE);
    atlas.on(url, fails(404));
    await expect(settle(fetchPicture(createScope(), picture, size))).resolves.toEqual({
      kind: 'unavailable',
      reason,
      url,
    });
    expect(atlas.urls).toEqual([url]);
  });

  it('is a result when a page keeps coming in its place', async () => {
    const picture = await pictureOf('SLC30A8', TISSUE);
    atlas.on(TISSUE_MEDIUM, sends(NOT_FOUND_PAGE));
    await expect(settle(fetchPicture(createScope(), picture, 'medium'))).resolves.toEqual({
      kind: 'unavailable',
      reason: 'not_an_image',
      url: TISSUE_MEDIUM,
    });
    expect(atlas.requests).toHaveLength(3);
  });

  it('is an error when HPA is down', async () => {
    const picture = await pictureOf('SLC30A8', TISSUE);
    atlas.on(TISSUE, fails(503));
    await expect(settleError(fetchPicture(createScope(), picture, 'full'))).resolves.toMatchObject({
      data: { reason: 'upstream_unavailable' },
    });
  });
});

describe('a picture on another host', () => {
  it.each([
    'https://example.org/76165/a.jpg',
    'http://images.proteinatlas.org/76165/a.jpg',
    'https://images.proteinatlas.org.example.org/76165/a.jpg',
    'https://images.proteinatlas.org:8443/76165/a.jpg',
    'https://www.proteinatlas.org/76165/a.jpg',
    'file:///76165/a.jpg',
    'not an address',
  ])('is not asked for: %s', async (url) => {
    const picture = { ...(await pictureOf('SLC30A8', TISSUE)), url };
    await expect(settle(fetchPicture(createScope(), picture, 'full'))).resolves.toEqual({
      kind: 'unavailable',
      reason: 'other_host',
      url,
    });
    expect(atlas.requests).toHaveLength(0);
  });

  it('is not asked for when only the file of one color is elsewhere', async () => {
    const picture = await pictureOf('SLC30A8', FIELD);
    const file = { color: 'green', marks: 'Target protein', url: 'https://example.org/a.jpg' };
    await expect(
      settle(fetchPicture(createScope(), picture, 'medium', file)),
    ).resolves.toMatchObject({ kind: 'unavailable', reason: 'other_host' });
    expect(atlas.requests).toHaveLength(0);
  });
});
