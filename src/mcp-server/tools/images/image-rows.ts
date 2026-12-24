/**
 * @fileoverview Pictures and the gene's picture list as rows of the output.
 * @module mcp-server/tools/images/image-rows
 */

import { genePageUrl } from '@/mcp-server/shared/credits.js';
import { patientCounts } from '@/mcp-server/shared/schemas.js';
import { spellLevel } from '@/services/atlas/picture-selection.js';
import {
  type AntibodyRecord,
  type CellTypeReading,
  type GeneRecord,
  PICTURE_KINDS,
  type PictureKind,
  type PicturePatient,
  type PictureRef,
} from '@/services/atlas/types.js';
import type { GeneEntry, ReleaseId } from '@/services/vocabulary/types.js';
import { given } from '@/utils/given.js';
import type { ImagesOutput, PictureRow } from './images-output.js';
import type { MissingPicture, ServedPicture } from './read-page.js';

/** @param record The gene's, for what a tumor's reading covers and how other patients were read. */
export function describePicture(
  { channel, file, picture }: ServedPicture,
  { antibodies, pictures }: Pick<GeneRecord, 'antibodies' | 'pictures'>,
  gene: GeneEntry,
  release: ReleaseId,
): PictureRow {
  const channels = channel ? [channel] : picture.channels;
  return {
    name: picture.name,
    view: picture.view,
    antibody_id: picture.antibodyId,
    ...given({
      sample: picture.sample,
      panel: picture.panel,
      reliability: picture.reliability,
      cell_types: picture.cellTypes?.map(describeCellType),
      patient: picture.patient && {
        ...describePatient(picture.patient),
        ...(picture.kind === 'cancer' && { pictures_read: countOfTumor(picture, pictures) }),
      },
      patients_by_level: patientsByLevel(picture, antibodies),
      locations: picture.locations && [...picture.locations],
      channels: channels?.map(({ color, marks }) => ({ color, marks })),
      // Full copies differ in width, so how far a medium one was shrunk isn't known.
      scale_um_per_px: file.size === 'full' ? picture.scaleUmPerPx : undefined,
      z_index: picture.zIndex,
      z_planes: picture.zPlanes,
      lanes: picture.lanes && [...picture.lanes],
      caption: picture.caption,
    }),
    mime_type: file.mimeType,
    bytes: file.bytes.byteLength,
    data: Buffer.from(file.bytes).toString('base64'),
    image_url: file.url,
    page_url: genePageUrl(release, gene, PAGE[picture.kind](picture)),
  };
}

/** The tab of a gene's page that shows a picture. */
const PAGE: Readonly<Record<PictureKind, (picture: PictureRef) => string>> = {
  tissue: ({ name }) => `tissue/${name}`,
  cancer: ({ name }) => `cancer/${name}`,
  cell: () => 'subcellular',
  multiplex: ({ name }) => `tissue/${name}`,
  western_blot: () => 'summary/antibody',
};

const describeReading = ({
  intensity,
  level,
  location,
  quantity,
}: Pick<CellTypeReading, 'intensity' | 'level' | 'location' | 'quantity'>) =>
  given({
    level: level === undefined ? undefined : spellLevel(level),
    intensity,
    quantity,
    location,
  });

const describeCellType = (reading: CellTypeReading) => ({
  cell_type: reading.cellType,
  ...describeReading(reading),
  ...given({ overlap: reading.overlap }),
});

const describePatient = (patient: PicturePatient) => ({
  ...given({ sex: patient.sex, age: patient.age, patient_id: patient.patientId }),
  ...describeReading(patient),
  ...given({ tissue_notes: patient.tissueNotes && [...patient.tissueNotes] }),
});

/** HPA reads a patient's tumor once, over all its pictures with an antibody. */
const countOfTumor = (
  { antibodyId, kind, name, patient }: PictureRef,
  pictures: readonly PictureRef[],
): number =>
  pictures.filter(
    (other) =>
      other.kind === kind &&
      other.antibodyId === antibodyId &&
      other.name === name &&
      other.patient?.patientId === patient?.patientId,
  ).length;

/**
 * How many patients of a tumor picture's cancer HPA read at each level, because one
 * patient says little of the others. These are HPA's own counts: some patients have a
 * reading and no picture to count. Undefined when HPA published none.
 */
function patientsByLevel(
  { antibodyId, kind, name }: PictureRef,
  antibodies: readonly AntibodyRecord[],
): PictureRow['patients_by_level'] {
  if (kind !== 'cancer') return;
  const staining = antibodies
    .find(({ id }) => id === antibodyId)
    ?.tumorStaining.find(({ cancer }) => cancer === name);
  return staining && patientCounts(staining);
}

export const describeMissing = ({
  picture,
  reason,
  retryWith,
  url,
}: MissingPicture): ImagesOutput['unavailable'][number] => ({
  name: picture.name,
  image_url: url,
  reason,
  ...given({ retry_with: retryWith }),
});

// ── What there is ───────────────────────────────────────────────────────

/** Crops repeat a listed picture, so they aren't counted. */
const wholeOnes = (pictures: readonly PictureRef[], kind: PictureKind): PictureRef[] =>
  pictures.filter((picture) => picture.kind === kind && picture.view === 'whole');

/** Each antibody's pictures of one kind, with the names of those from the antibody in use. */
export function listAntibodies(
  pictures: readonly PictureRef[],
  kind: PictureKind,
  inUse: string | undefined,
): ImagesOutput['available'] {
  const byAntibody = Map.groupBy(wholeOnes(pictures, kind), ({ antibodyId }) => antibodyId);
  return Array.from(byAntibody, ([antibodyId, own]) => ({
    kind,
    antibody_id: antibodyId,
    pictures: own.length,
    // A blot is named after its antibody.
    ...(antibodyId === inUse &&
      kind !== 'western_blot' && { names: [...new Set(own.map(({ name }) => name))] }),
  }));
}

export const countOtherKinds = (
  pictures: readonly PictureRef[],
  asked: PictureKind,
): ImagesOutput['other_kinds'] =>
  PICTURE_KINDS.flatMap((kind) => {
    const { length } = wholeOnes(pictures, kind);
    return kind !== asked && length > 0 ? [{ kind, pictures: length }] : [];
  });
