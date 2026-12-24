/**
 * @fileoverview Which of a gene's pictures answer a request, in HPA's order, and
 * what the request named that has none.
 * @module services/atlas/picture-selection
 */

import { type McpError, notFound } from '@cyanheads/mcp-ts-core/errors';
import { fold } from '@/services/vocabulary/fold.js';
import { STAINING_LEVELS, type StainingLevel } from '@/services/vocabulary/sources.js';
import { given } from '@/utils/given.js';
import { everyOne } from '@/utils/word-lists.js';
import type { ChannelFile, PictureKind, PictureRef, PictureSize } from './types.js';

export interface PictureRequest {
  /** Every patient or field, instead of the first for each name. */
  readonly allSamples?: boolean;
  readonly antibody?: string | undefined;
  /** A color, or what it marks. */
  readonly channel?: string | undefined;
  readonly kind: PictureKind;
  /** Read by eye: a tumor has one for each patient, a tissue one for each cell type. */
  readonly level?: StainingLevel | undefined;
  /** As `resolvePictureNames` gives them. */
  readonly names?: readonly string[] | undefined;
}

export interface ChosenPicture {
  /** The color to show alone. */
  readonly channel?: ChannelFile;
  readonly picture: PictureRef;
}

/** Part of a request that no picture answers. Without a name, the request had none. */
export type LeftOut = { readonly antibodyId: string; readonly name?: string } & (
  | {
      readonly why: 'no_picture';
      /** The gene's antibodies that do have one of this name. */
      readonly elsewhere: readonly string[];
    }
  | { readonly why: 'channel' }
  | {
      readonly why: 'level';
      /** The levels its pictures do have, strongest first. */
      readonly levels: readonly StainingLevel[];
    }
);

export interface PictureSelection {
  /**
   * The antibody asked for, or the default one. A name it has no picture of is
   * shown from another when none was asked for. Undefined when the gene has no
   * picture of the kind.
   */
  readonly antibodyId?: string;
  readonly chosen: readonly ChosenPicture[];
  readonly leftOut: readonly LeftOut[];
  /** Names shown from another antibody than `antibodyId`. */
  readonly substitutes: readonly { antibodyId: string; name: string }[];
}

/**
 * Chooses from the pictures of one gene record, which come in the order that
 * `GeneRecord` promises.
 *
 * @throws {McpError} `antibody_not_found` when the gene has pictures of this kind, but
 *   none from the antibody; `channel_not_found` when no picture in question has the channel.
 */
export function selectPictures(
  pictures: readonly PictureRef[],
  request: PictureRequest,
): PictureSelection {
  const ofKind = pictures.filter(({ kind }) => kind === request.kind);
  const [first] = ofKind;
  if (!first) return { chosen: [], leftOut: [], substitutes: [] };
  const antibodyId =
    request.antibody === undefined
      ? first.antibodyId
      : findAntibody(ofKind, request.kind, request.antibody);

  const groups = request.names
    ? request.names.map((name) => groupOfName(ofKind, request, antibodyId, name))
    : [groupWithoutName(ofKind, request, antibodyId)];
  const answers = groups.map((group) => answerFrom(group, request, ofKind));

  const leftOut = answers.flatMap((answer) => answer.leftOut ?? []);
  const chosen = answers
    .flatMap((answer) => answer.chosen)
    .sort((one, other) => one.position - other.position)
    .map(({ position: _order, ...picture }) => picture);
  const { channel } = request;
  if (
    channel !== undefined &&
    chosen.length === 0 &&
    leftOut.some(({ why }) => why === 'channel')
  ) {
    throw channelNotFound(
      channel,
      groups.flatMap((group) => group.candidates),
    );
  }
  return {
    antibodyId,
    chosen,
    leftOut,
    substitutes: groups.flatMap((group) =>
      group.name !== undefined && group.antibodyId !== antibodyId && group.candidates.length > 0
        ? { name: group.name, antibodyId: group.antibodyId }
        : [],
    ),
  };
}

/**
 * Whether a picture fills a call by itself: a full copy, a whole multiplex sample,
 * which has no smaller copy, and the crop HPA shows of cells.
 */
export const isLarge = ({ picture }: ChosenPicture, size: PictureSize): boolean =>
  size === 'full' ||
  (picture.kind === 'multiplex' && picture.view === 'whole') ||
  (picture.kind === 'cell' && picture.view === 'crop');

/** A level as the inputs spell it: the record writes `not detected`. */
export const spellLevel = (level: string): string => level.replaceAll(' ', '_');

// ── Candidates ──────────────────────────────────────────────────────────

/** The pictures one part of the request is answered from, before level and channel. */
interface Group {
  readonly antibodyId: string;
  readonly candidates: readonly PictureRef[];
  readonly elsewhere: readonly string[];
  /** Chosen by HPA one by one, so all are shown. */
  readonly isHandPicked: boolean;
  readonly name?: string;
}

function groupOfName(
  ofKind: readonly PictureRef[],
  request: PictureRequest,
  antibodyId: string,
  name: string,
): Group {
  const key = fold(name);
  const named = samplesOf(ofKind, request).filter((picture) => fold(picture.name) === key);
  const holders = [...new Set(named.map((picture) => picture.antibodyId))];
  const [substitute] = request.antibody === undefined ? holders : [];
  const used = holders.includes(antibodyId) ? antibodyId : (substitute ?? antibodyId);
  return {
    name,
    antibodyId: used,
    candidates: named.filter((picture) => picture.antibodyId === used),
    elsewhere: holders.filter((holder) => holder !== used),
    isHandPicked: false,
  };
}

/** HPA's own choice, unless the request can only be answered from the samples. */
function groupWithoutName(
  ofKind: readonly PictureRef[],
  request: PictureRequest,
  antibodyId: string,
): Group {
  const about = { antibodyId, elsewhere: [] };
  if (!request.allSamples && request.level === undefined) {
    const crops = (
      request.antibody === undefined
        ? // The gene's crops lead the list, whichever antibody each came from.
          ofKind.slice(0, indexOfFirstWhole(ofKind))
        : ofKind.filter((picture) => picture.view === 'crop' && picture.antibodyId === antibodyId)
    ).filter((crop) => request.channel === undefined || findChannel(crop, request.channel));
    if (crops.length > 0) return { ...about, candidates: crops, isHandPicked: true };
  }
  // A blot tests its antibody, so one that failed must not stand for the gene alone.
  const isOfAnyAntibody = request.kind === 'western_blot' && request.antibody === undefined;
  return {
    ...about,
    candidates: samplesOf(ofKind, request).filter(
      (picture) => isOfAnyAntibody || picture.antibodyId === antibodyId,
    ),
    isHandPicked: false,
  };
}

const indexOfFirstWhole = (pictures: readonly PictureRef[]): number => {
  const index = pictures.findIndex(({ view }) => view === 'whole');
  return index === -1 ? pictures.length : index;
};

/**
 * The pictures that can stand for a name. No file shows a whole multiplex sample in
 * all its colors, so there the crop is the better first picture.
 */
const samplesOf = (
  ofKind: readonly PictureRef[],
  { allSamples, kind }: PictureRequest,
): readonly PictureRef[] =>
  kind === 'multiplex' && !allSamples ? ofKind : ofKind.filter(({ view }) => view === 'whole');

// ── Level, channel, and the first of each ───────────────────────────────

interface Answer {
  readonly chosen: readonly (ChosenPicture & { position: number })[];
  readonly leftOut?: LeftOut;
}

function answerFrom(group: Group, request: PictureRequest, ofKind: readonly PictureRef[]): Answer {
  const { antibodyId, candidates, elsewhere, name } = group;
  const { channel, level } = request;
  const about = { antibodyId, ...given({ name }) };
  if (candidates.length === 0) {
    return { chosen: [], leftOut: { ...about, why: 'no_picture', elsewhere } };
  }

  const atLevel =
    level === undefined
      ? candidates
      : candidates.filter((picture) => levelsOf(picture).includes(level));
  if (atLevel.length === 0) {
    const found = new Set(candidates.flatMap(levelsOf));
    const levels = STAINING_LEVELS.toReversed().filter((known) => found.has(known));
    return { chosen: [], leftOut: { ...about, why: 'level', levels } };
  }

  const shown = atLevel.flatMap((picture) => {
    const position = ofKind.indexOf(picture);
    if (channel === undefined) return [{ position, picture }];
    const file = findChannel(picture, channel);
    return file ? [{ position, picture: wholeOf(picture, file, ofKind), channel: file }] : [];
  });
  if (shown.length === 0) return { chosen: [], leftOut: { ...about, why: 'channel' } };
  return { chosen: group.isHandPicked || request.allSamples ? shown : firstOfEach(shown) };
}

const levelsOf = ({ cellTypes, patient }: PictureRef): string[] =>
  [patient?.level, ...(cellTypes ?? []).map(({ level }) => level)].flatMap((level) =>
    level === undefined ? [] : spellLevel(level),
  );

/** One picture for each reading: HPA read some tissues in two samples, and some with two panels. */
function firstOfEach<T extends ChosenPicture>(pictures: readonly T[]): T[] {
  const seen = new Set<string>();
  return pictures.filter(({ picture: { name, panel, sample } }) => {
    const key = [name, panel, sample].join('\n');
    return !seen.has(key) && seen.add(key);
  });
}

const findChannel = ({ channelFiles }: PictureRef, channel: string): ChannelFile | undefined => {
  const asked = singular(channel);
  return (
    channelFiles?.find(({ color }) => singular(color) === asked) ??
    channelFiles?.find(({ marks }) => singular(marks) === asked)
  );
};

const singular = (text: string): string => fold(text).replace(/s$/, '');

/** One color exists of whole pictures only, so a crop gives way to the picture it was cut from. */
function wholeOf(
  picture: PictureRef,
  file: ChannelFile,
  ofKind: readonly PictureRef[],
): PictureRef {
  if (picture.view === 'whole') return picture;
  const source = ofKind.find(
    (other) => other.view === 'whole' && other.channelFiles?.some(({ url }) => url === file.url),
  );
  return { ...picture, view: 'whole', ...given({ scaleUmPerPx: source?.scaleUmPerPx }) };
}

// ── Errors ──────────────────────────────────────────────────────────────

function findAntibody(ofKind: readonly PictureRef[], kind: PictureKind, asked: string): string {
  const antibodies = [...new Set(ofKind.map(({ antibodyId }) => antibodyId))];
  const found = antibodies.find((antibodyId) => fold(antibodyId) === fold(asked));
  if (found !== undefined) return found;
  throw notFound(
    `The Human Protein Atlas has no ${kind} picture of this gene from the antibody "${asked}". Antibodies with one: ${everyOne.format(antibodies)}.`,
    { reason: 'antibody_not_found', antibody: asked, kind, antibodies },
  );
}

function channelNotFound(channel: string, candidates: readonly PictureRef[]): McpError {
  const channels = new Map(
    candidates
      .flatMap(({ channelFiles }) => channelFiles ?? [])
      .map(({ color, marks }) => [`${marks} (${color})`, { color, marks }]),
  );
  return notFound(
    channels.size > 0
      ? `None of these pictures has the channel "${channel}". Their channels: ${everyOne.format(channels.keys())}.`
      : `None of these pictures has the channel "${channel}", or any other.`,
    { reason: 'channel_not_found', channel, channels: [...channels.values()] },
  );
}
