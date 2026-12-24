/**
 * @fileoverview Immunofluorescence pictures of human cells listed in a gene record.
 * @module services/atlas/cell-pictures
 */

import { given } from '@/utils/given.js';
import { verdictOf } from './record-readings.js';
import { type RecordElement, readNumber } from './record-xml.js';
import type { AntibodyRecord, ChannelFile, PictureRef } from './types.js';

/** The parts that show where the protein is. The others show cells with the protein knocked down. */
export const humanCellAssays = (antibody: RecordElement): RecordElement[] =>
  antibody
    .all('cellExpression')
    .flatMap((expression) => expression.all('subAssay'))
    .filter((assay) => assay.attribute('type') === 'human');

export const readCellLines = (assay: RecordElement): AntibodyRecord['cellLines'] =>
  assay.all('data').flatMap((line) => {
    const name = line.textOf('cellLine');
    return name ? [{ name, locations: readLocations(line) }] : [];
  });

const readLocations = (line: RecordElement): string[] =>
  line.all('location').flatMap((location) => location.text ?? []);

/** One focal plane of a field of cells. Most fields have only one. */
interface Plane {
  /** The plane HPA shows of its field. */
  readonly isShown: boolean;
  readonly picture: PictureRef;
  readonly scaleUmPerPx: number | undefined;
  /** The address up to the colors, which a crop of the plane shares. */
  readonly stem: string;
}

/** One antibody's crops chosen by HPA, and its fields by cell line. */
export function readCellPictures(assay: RecordElement, antibodyId: string) {
  const planes = readPlanes(assay, antibodyId);
  return {
    crops: assay.all('image').flatMap((image) => {
      const url = image.textOf('imageUrl');
      const plane = planes.find(({ stem }) => url === `${stem}_selected.jpg`);
      if (!(url && plane)) return [];
      const caption = image.attribute('description');
      return [
        {
          ...plane.picture,
          ...given({ caption }),
          url,
          representative: true,
          view: 'crop' as const,
        },
      ];
    }),
    fields: planes
      .filter(({ isShown }) => isShown)
      .map(({ picture, scaleUmPerPx }) => ({ ...picture, ...given({ scaleUmPerPx }) })),
  };
}

function readPlanes(assay: RecordElement, antibodyId: string): Plane[] {
  const reliability = verdictOf(assay);
  return assay.all('data').flatMap((line) => {
    const name = line.textOf('cellLine');
    if (!name) return [];
    const about = {
      antibodyId,
      kind: 'cell',
      name,
      representative: false,
      view: 'whole',
      locations: readLocations(line),
      ...given({ reliability }),
    } as const;
    return line
      .all('assayImage')
      .flatMap((assayImage) => assayImage.all('image'))
      .flatMap((field) => readField(field, about));
  });
}

/** The colors at the end of a file name, as in `2116_G5_2_blue_red_green.jpg`. */
const COLORS_IN_NAME = /(?:_(?:blue|green|red|yellow))+(?=\.jpg$)/;

function readField(field: RecordElement, about: Omit<PictureRef, 'url'>): Plane[] {
  const stains = field.all('channel').flatMap((channel) => {
    const color = channel.attribute('color');
    const marks = channel.text;
    return color && marks ? [{ color, marks }] : [];
  });
  const planes = field.all('imageUrl');
  const shown = planes.find((plane) => plane.attribute('z_selected') === 'true') ?? planes[0];
  return planes.flatMap((plane) => {
    const url = plane.text;
    if (!url) return [];
    const zIndex = readNumber(plane.attribute('z_index'));
    const colors = COLORS_IN_NAME.exec(url)?.[0];
    const stem = colors ? url.slice(0, url.lastIndexOf(colors)) : url;
    return [
      {
        isShown: plane === shown,
        stem,
        scaleUmPerPx: readNumber(field.attribute('scale')),
        picture: {
          ...about,
          url,
          ...(colors && {
            channels: stains.filter(({ color }) => colors.split('_').includes(color)),
            channelFiles: stains.map(
              ({ color, marks }): ChannelFile => ({ color, marks, url: `${stem}_${color}.jpg` }),
            ),
          }),
          ...(zIndex !== undefined && { zIndex, zPlanes: planes.length }),
        },
      },
    ];
  });
}
