/**
 * @fileoverview Sentences about what an answer with pictures lacks, or shows in
 * place of what was asked for.
 * @module mcp-server/tools/images/gaps
 */

import type { LeftOut, PictureSelection } from '@/services/atlas/picture-selection.js';
import type { PictureKind, PictureRef, PictureSize } from '@/services/atlas/types.js';
import type { GeneEntry } from '@/services/vocabulary/types.js';
import { countOtherKinds } from './image-rows.js';
import type { PictureRow } from './images-output.js';
import type { PicturePage } from './read-page.js';

const everyOne = new Intl.ListFormat('en', { type: 'conjunction' });

/** As a sentence calls one picture of the kind. */
const NOUN: Readonly<Record<PictureKind, string>> = {
  tissue: 'tissue picture',
  cancer: 'tumor picture',
  cell: 'cell picture',
  multiplex: 'multiplex picture',
  western_blot: 'western blot',
};

/**
 * What HPA's readings cover. None is of a single picture, and a sample can look
 * unstained beside a level of high that another sample of the same tumor gave.
 */
const SCOPE_OF_READING: Readonly<Record<PictureKind, string | undefined>> = {
  tissue:
    'The levels of the cell types are one reading of the tissue with this antibody, over all its samples, so a single picture can look weaker or stronger.',
  cancer:
    "The level of a tumor is one reading of the patient's tumor, over all its pictures, so a single picture can look weaker or stronger.",
  cell: 'The places the protein was seen are for the cell line, over all its pictures, not for each one.',
  multiplex:
    'The overlap with each cell type is one reading of the tissue, over all its samples, not of a single picture.',
  western_blot: undefined,
};

/** @param shown The pictures in the answer. */
export function describeScope(
  kind: PictureKind,
  shown: readonly PictureRow[],
  allSamples: boolean,
): string[] {
  const scope = SCOPE_OF_READING[kind];
  if (scope === undefined || shown.length === 0) return [];
  if (kind !== 'cancer') return [scope];
  if (shown.every(({ patient }) => patient?.pictures_read === 1)) return [];
  return [allSamples ? scope : `${scope} Pass all_samples to see the others.`];
}

/** For a gene without a picture of the kind: the kinds it has. */
export function describeNoPictures(
  { antibodies, symbol }: GeneEntry,
  pictures: readonly PictureRef[],
  kind: PictureKind,
): string {
  const others = countOtherKinds(pictures, kind);
  if (others.length > 0) {
    const listed = others.map((other) => `${other.kind} (${other.pictures})`);
    return `No ${kind} pictures for ${symbol}. It has ${everyOne.format(listed)}.`;
  }
  const why = antibodies.length === 0 ? ': HPA has no antibody for it' : '';
  return `${symbol} has no staining pictures of any kind${why}.`;
}

/**
 * Says whose pictures these are when the default antibody isn't one HPA chose a
 * representative picture from. Tumors have none of their own, so there the antibody
 * of the representative tissue picture counts. Blots are shown for every antibody.
 */
export function describeDefaultAntibody(
  pictures: readonly PictureRef[],
  kind: PictureKind,
  antibodyId: string,
): string[] {
  const leadOf = (of: PictureKind) => pictures.find((picture) => picture.kind === of);
  if (kind === 'western_blot') return [];
  const tissue = leadOf('tissue');
  if (leadOf(kind)?.representative) return [];
  if (tissue?.representative && tissue.antibodyId === antibodyId) return [];
  return [
    `HPA chose no representative ${NOUN[kind]} for this gene. This answer uses ${antibodyId}, the first antibody with one; available lists them all.`,
  ];
}

/** The names, level, and channel that no picture answers, and names shown from another antibody. */
export const describeSelection = (
  { antibodyId, leftOut, substitutes }: PictureSelection,
  kind: PictureKind,
): string[] => [
  ...substitutes.map(
    (substitute) =>
      `${antibodyId}, the default antibody, has no ${NOUN[kind]} of ${substitute.name}, so ${substitute.antibodyId}'s is shown.`,
  ),
  ...leftOut.map((part) => describeLeftOut(part, NOUN[kind])),
];

function describeLeftOut(part: LeftOut, noun: string): string {
  const { antibodyId, name } = part;
  const ofName = name === undefined ? '' : ` of ${name}`;
  switch (part.why) {
    case 'no_picture': {
      const [first, ...others] = part.elsewhere;
      if (first === undefined) {
        return `HPA has no ${noun}${ofName} for this gene. available lists the names it has.`;
      }
      const instead =
        others.length === 0
          ? `${first} has one: pass that in antibody`
          : `${everyOne.format(part.elsewhere)} have one: pass one of them in antibody`;
      return `${antibodyId} has no ${noun}${ofName}. ${instead}, or leave antibody out.`;
    }
    case 'level': {
      const levels =
        part.levels.length > 0
          ? `Its readings there are ${everyOne.format(part.levels)}.`
          : 'HPA published no reading there.';
      return `${antibodyId} has no ${noun}${ofName} at that level. ${levels}`;
    }
    case 'channel':
      return `The pictures${ofName} don't have that channel.`;
    default:
      return part satisfies never;
  }
}

/** What the size asked for comes to, where that isn't plain from the picture. */
export function describeSize(
  { chosen }: PictureSelection,
  size: PictureSize,
  kind: PictureKind,
): string[] {
  const sentences: string[] = [];
  if (size === 'full' && chosen.some(({ picture }) => picture.view === 'crop')) {
    const instead =
      kind === 'multiplex' ? 'pass channel, one color at a time' : 'pass its name in names';
    sentences.push(`A crop has no larger copy. For a whole picture at full size, ${instead}.`);
  }
  if (
    kind === 'multiplex' &&
    chosen.some(({ channel, picture }) => picture.view === 'whole' && !channel)
  ) {
    sentences.push(
      'HPA has no file of a whole multiplex sample with all its colors, so the antibody is shown alone. Pass channel for a cell type.',
    );
  }
  return sentences;
}

/**
 * For pictures that each fill a call: why, and how to get smaller ones.
 *
 * @param next Offset of the next one.
 */
export function describeOneEach(
  { chosen }: PictureSelection,
  size: PictureSize,
  kind: PictureKind,
  next: number | undefined,
): string[] {
  const more =
    next === undefined ? [] : [`${chosen.length} match: pass offset ${next} for the next.`];
  if (size === 'full') {
    return more.length > 0 ? ['Pictures at full size come one per call.', ...more] : [];
  }
  const why =
    kind === 'multiplex'
      ? 'HPA has whole multiplex samples at full size only, so they come one per call.'
      : "HPA's representative cell pictures have one size and come one per call. To get smaller ones, several per call, pass cell lines in names.";
  return [why, ...more];
}

/** What became of the page's downloads. */
export function describePage({ isFullInstead, served, unavailable }: PicturePage): string[] {
  const sentences: string[] = [];
  if (isFullInstead) {
    sentences.push('HPA has no medium copy of this picture, so the full one is shown.');
  }
  if (unavailable.length > 0) {
    const asked = served.length + unavailable.length;
    sentences.push(
      `${unavailable.length} of ${asked} ${asked === 1 ? 'picture' : 'pictures'} on this page could not be shown: see unavailable.`,
    );
  }
  return sentences;
}
