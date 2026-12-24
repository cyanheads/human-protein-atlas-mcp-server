/**
 * @fileoverview Pictures of stained tissue and tumors listed in a gene record.
 * @module services/atlas/tissue-pictures
 */

import { given } from '@/utils/given.js';
import {
  plainTissueName,
  readCellTypes,
  readDonor,
  readStaining,
  type SpellCellType,
  sampleNumber,
} from './record-readings.js';
import type { RecordElement } from './record-xml.js';
import type { PictureRef } from './types.js';

/** A tissue or cancer that one antibody was used on. */
export interface StainedTissue {
  /** What every picture of it shares. */
  readonly about: Omit<PictureRef, 'url'>;
  /** The name as the record has it, with its sample number. */
  readonly label: string;
  /** By patient, then sample. */
  readonly samples: readonly PictureRef[];
}

interface Stain {
  readonly antibodyId: string;
  readonly kind: 'cancer' | 'tissue';
  readonly reliability: string | undefined;
}

/** Every tissue or cancer of one antibody, in the record's order. */
export const readStainedTissues = (
  assay: RecordElement,
  { antibodyId, kind, reliability }: Stain,
  spell: SpellCellType,
): StainedTissue[] =>
  assay.all('data').flatMap((data) => {
    const label = data.textOf('tissue');
    if (!label) return [];
    const about: StainedTissue['about'] = {
      antibodyId,
      kind,
      name: plainTissueName(label),
      representative: false,
      view: 'whole',
      ...given({ reliability, sample: sampleNumber(label) }),
      // For a cancer these are only counts of patients: the readings are the patients' own.
      ...(kind === 'tissue' && { cellTypes: readCellTypes(data, spell) }),
    };
    return [{ label, about, samples: readSamples(data, about) }];
  });

const readSamples = (data: RecordElement, about: StainedTissue['about']): PictureRef[] =>
  data.all('patient').flatMap((patient) => {
    const donor = { ...readDonor(patient), ...readStaining(patient) };
    return patient.all('sample').flatMap((sample) => {
      const tissueNotes = readTissueNotes(sample);
      return sample
        .all('assayImage')
        .flatMap((assayImage) => assayImage.all('image'))
        .flatMap((image) => image.textOf('imageUrl') ?? [])
        .map((url) => ({
          ...about,
          url,
          patient: { ...donor, ...(tissueNotes.length > 0 && { tissueNotes }) },
        }));
    });
  });

const readTissueNotes = (sample: RecordElement): string[] => [
  ...new Set(
    sample
      .all('snomedParameters')
      .flatMap((parameters) => parameters.all('snomed'))
      .flatMap((term) => term.attribute('tissueDescription') ?? []),
  ),
];

// ── Crops ───────────────────────────────────────────────────────────────

/** The crops HPA chose to stand for one antibody. */
export const readAntibodyCrops = (
  assay: RecordElement,
  tissues: readonly StainedTissue[],
): PictureRef[] =>
  assay.all('image').flatMap((image) => {
    const url = image.textOf('imageUrl');
    if (!url) return [];
    const caption = image.attribute('description');
    const captioned = tissuesInCaption(caption, tissues);
    // One sample can be listed under two tissues, so the captioned one goes first.
    const source =
      findSample(url, captioned) ?? findSample(url, tissues) ?? describeTissue(captioned);
    return source ? [{ ...source, ...given({ caption }), ...CROP, url }] : [];
  });

/** The crops HPA chose to stand for the gene. They can come from several antibodies. */
export const readGeneCrops = (
  expression: RecordElement | undefined,
  tissues: readonly StainedTissue[],
): PictureRef[] =>
  (expression?.all('image') ?? []).flatMap((image) => {
    const url = image.textOf('imageUrl');
    if (!url) return [];
    const label = image.textOf('tissue');
    const labelled = tissues.filter((tissue) => tissue.label === label);
    const source =
      findSample(url, labelled) ??
      describeTissue(labelled.filter(({ about }) => isFrom(url, about.antibodyId)));
    return source ? [{ ...source, ...CROP, url }] : [];
  });

const CROP = { representative: true, view: 'crop' } as const;

/** A crop is named after the sample it was cut from, except for old ones called `ihc_selected`. */
function findSample(cropUrl: string, tissues: readonly StainedTissue[]): PictureRef | undefined {
  const url = cropUrl.replace(/(?:_rna)?_selected(?=\.\w+$)/, '');
  for (const { samples } of tissues) {
    const sample = samples.find((picture) => picture.url === url);
    if (sample) return sample;
  }
  return;
}

/** What is known of a crop without its sample. Two samples of a tissue have two readings, so neither is given. */
function describeTissue([tissue, ...others]: readonly StainedTissue[]):
  | StainedTissue['about']
  | undefined {
  if (!tissue || others.length === 0) return tissue?.about;
  const { cellTypes: _oneOfSeveral, sample: _unknown, ...about } = tissue.about;
  return about;
}

/** Reads `lymph node` from `Immunohistochemical staining of human lymph node shows …`. */
function tissuesInCaption(
  caption: string | undefined,
  tissues: readonly StainedTissue[],
): readonly StainedTissue[] {
  const subject = caption?.toLowerCase().split(' of human ')[1];
  if (!subject) return [];
  const named = tissues.filter(({ about }) => subject.startsWith(`${about.name} `));
  const longest = Math.max(...named.map(({ about }) => about.name.length));
  return named.filter(({ about }) => about.name.length === longest);
}

/** Whether a picture's folder is the antibody's number: `/76165/` holds the pictures of HPA076165. */
const isFrom = (url: string, antibodyId: string): boolean =>
  url.includes(`.org/${Number(antibodyId.replace(/^\D+/, ''))}/`);
