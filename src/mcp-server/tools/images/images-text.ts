/**
 * @fileoverview An answer with pictures as content blocks: one text that describes
 * each picture by its position, then the pictures in that order.
 * @module mcp-server/tools/images/images-text
 */

import { facts, heading, link, sections, table, titled } from '@/mcp-server/shared/render.js';
import type { ImagesOutput, PictureRow } from './images-output.js';

const KIND_TITLE: Readonly<Record<ImagesOutput['kind'], string>> = {
  tissue: 'staining in normal tissue',
  cancer: 'staining in tumors',
  cell: 'immunofluorescence inside cells',
  multiplex: 'multiplex staining',
  western_blot: 'western blots',
};

export const formatImages = (result: ImagesOutput) => [
  { type: 'text' as const, text: renderImages(result) },
  ...result.pictures.map(({ data, mime_type }) => ({
    type: 'image' as const,
    data,
    mimeType: mime_type,
  })),
];

const renderImages = (result: ImagesOutput): string =>
  sections(
    heading(2, `${result.symbol}: ${KIND_TITLE[result.kind]}`),
    facts(
      ['Description', result.description],
      ['Ensembl ID', result.ensembl_id],
      ['UniProt', result.uniprot],
      ['Asked as', result.inputs],
      ['Also a synonym of', result.also_synonym_of],
    ),
    facts(
      ['Kind', result.kind],
      ['Size', result.size],
      ['Shown here', result.pictures.length],
      ['Total', result.total],
      ['Next offset', result.next_offset],
    ),
    // Before the pictures, because it changes how each one is read.
    ...result.caveats.map((caveat) => facts(['Caveat', caveat])),
    ...result.pictures.map((picture, index) => renderPicture(picture, index + 1)),
    titled(
      3,
      'Unavailable pictures',
      table(
        ['Name', 'Reason', 'Retry with size', 'Retry with offset', 'Retry with limit', 'Address'],
        result.unavailable.map(({ name, reason, retry_with, image_url }) => [
          name,
          reason,
          retry_with?.size,
          retry_with?.offset,
          retry_with?.limit,
          link('picture', image_url),
        ]),
      ),
    ),
    titled(
      3,
      'Available for this gene',
      table(
        ['Kind', 'Antibody', 'Pictures', 'Names'],
        [
          ...result.available.map(({ kind, antibody_id, pictures, names }) => [
            kind,
            antibody_id,
            pictures,
            names,
          ]),
          ...result.other_kinds.map(({ kind, pictures }) => [kind, 'all', pictures]),
        ],
      ),
    ),
  );

function renderPicture(picture: PictureRow, position: number): string {
  const { patient } = picture;
  return sections(
    heading(3, `Image ${position}: ${picture.name}`),
    facts(
      ['View', picture.view],
      ['Sample', picture.sample],
      ['Panel', picture.panel],
      ['Antibody', picture.antibody_id],
      ['Reliability', picture.reliability],
    ),
    facts(['Caption', picture.caption]),
    facts(
      ['Colors', picture.channels?.map(({ color, marks }) => `${color} = ${marks}`)],
      ['Micrometers per pixel', picture.scale_um_per_px],
      ['Focal plane', picture.z_index],
      ['Planes in the stack', picture.z_planes],
    ),
    picture.locations && facts(['Protein seen in', placesOf(picture.locations)]),
    facts(['Lanes, left to right', picture.lanes]),
    patient &&
      facts(
        ['Patient', patient.patient_id],
        ['Sex', patient.sex],
        ['Age', patient.age],
        ['Sample notes', patient.tissue_notes],
      ),
    patient &&
      facts(
        ["Level of this patient's tumor", patient.level],
        ['Intensity', patient.intensity],
        ['Quantity', patient.quantity],
        ['Location', patient.location],
        ['Pictures this reading covers', patient.pictures_read],
      ),
    facts(
      ['Patients of this cancer read with this antibody', picture.patients_by_level?.patients],
      ['High', picture.patients_by_level?.high],
      ['Medium', picture.patients_by_level?.medium],
      ['Low', picture.patients_by_level?.low],
      ['Not detected', picture.patients_by_level?.not_detected],
    ),
    picture.cell_types &&
      sections(
        "HPA's reading of the whole tissue, not of this picture alone:",
        table(
          ['Cell type', 'Level', 'Intensity', 'Quantity', 'Location', 'Overlap'],
          picture.cell_types.map((row) => [
            row.cell_type,
            row.level,
            row.intensity,
            row.quantity,
            row.location,
            row.overlap,
          ]),
        ),
      ),
    facts(
      ['File', `${picture.mime_type}, ${picture.bytes} bytes`],
      ['Address', link('picture', picture.image_url)],
      ['Page', link('Human Protein Atlas', picture.page_url)],
    ),
  );
}

/** An empty list is a finding: HPA looked, and saw the protein in no place it names. */
const placesOf = (locations: readonly string[]) =>
  locations.length > 0 ? locations : 'nowhere in this cell line';
