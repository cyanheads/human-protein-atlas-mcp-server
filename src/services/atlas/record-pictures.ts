/**
 * @fileoverview The list of a gene's pictures: which kinds it has, and their order.
 * @module services/atlas/record-pictures
 */

import { given } from '@/utils/given.js';
import { humanCellAssays, readCellPictures } from './cell-pictures.js';
import { ATLAS_ORIGIN } from './http-client.js';
import { readMultiplexPictures } from './multiplex-pictures.js';
import { type SpellCellType, verdictOf } from './record-readings.js';
import type { RecordElement } from './record-xml.js';
import {
  readAntibodyCrops,
  readGeneCrops,
  readStainedTissues,
  type StainedTissue,
} from './tissue-pictures.js';
import type { PictureRef } from './types.js';

/** One antibody's pictures of one kind. */
interface AntibodyPictures {
  readonly antibodyId: string;
  /** Chosen by HPA to stand for the antibody. */
  readonly crops: readonly PictureRef[];
  /** In the record's order. */
  readonly rest: readonly PictureRef[];
}

/** Every picture made to show where the protein is in human tissue and cells, in the order `GeneRecord` promises. */
export function readPictures(entry: RecordElement, spell: SpellCellType): PictureRef[] {
  const antibodies = entry.all('antibody').flatMap((antibody) => {
    const antibodyId = antibody.attribute('id');
    return antibodyId ? [readAntibodyPictures(antibody, antibodyId, spell)] : [];
  });

  const tissueCrops = readGeneCrops(
    entry.first('tissueExpression'),
    antibodies.flatMap(({ tissues }) => tissues),
  );
  const cellCropUrls = (entry.first('cellExpression')?.all('image') ?? []).map((image) =>
    image.textOf('imageUrl'),
  );
  const cellCrops = antibodies
    .flatMap(({ cell }) => cell.crops)
    .filter(({ url }) => cellCropUrls.includes(url));

  const tissue = arrange(tissueCrops, pick(antibodies, 'tissue'));
  const stainingAntibody = tissue[0]?.antibodyId;
  return [
    ...tissue,
    ...arrange([], pick(antibodies, 'cancer'), stainingAntibody),
    ...arrange(cellCrops, pick(antibodies, 'cell'), stainingAntibody),
    ...arrange([], pick(antibodies, 'multiplex'), stainingAntibody),
    ...arrange([], pick(antibodies, 'blot'), stainingAntibody),
  ];
}

type AntibodyKinds = ReturnType<typeof readAntibodyPictures>;

const pick = (
  antibodies: readonly AntibodyKinds[],
  kind: Exclude<keyof AntibodyKinds, 'tissues'>,
): AntibodyPictures[] => antibodies.map((antibody) => antibody[kind]);

/**
 * The gene's crops, then antibody by antibody. The antibody of the first crop leads,
 * or without one the antibody that stands for the gene's staining.
 */
function arrange(
  geneCrops: readonly PictureRef[],
  antibodies: readonly AntibodyPictures[],
  stainingAntibody?: string,
): PictureRef[] {
  const lead = geneCrops[0]?.antibodyId ?? stainingAntibody;
  const ordered = [
    ...antibodies.filter(({ antibodyId }) => antibodyId === lead),
    ...antibodies.filter(({ antibodyId }) => antibodyId !== lead),
  ];
  // For cells, the crop of the gene is also listed as the crop of its antibody.
  const isListed = new Set(geneCrops);
  return [
    ...geneCrops,
    ...ordered.flatMap(({ crops, rest }) => [
      ...crops.filter((crop) => !isListed.has(crop)),
      ...rest,
    ]),
  ];
}

function readAntibodyPictures(antibody: RecordElement, antibodyId: string, spell: SpellCellType) {
  const stainings = antibody.all('tissueExpression');
  // The record gives the verdict with normal tissue only. It is about the staining with this antibody.
  const reliability = stainings.map(verdictOf).find((verdict) => verdict !== undefined);
  const read = (kind: 'cancer' | 'tissue') => {
    const assays = stainings
      .filter((assay) => assay.attribute('assayType') === kind)
      .map((assay) => {
        const tissues = readStainedTissues(assay, { antibodyId, kind, reliability }, spell);
        return { tissues, crops: readAntibodyCrops(assay, tissues) };
      });
    const tissues: StainedTissue[] = assays.flatMap((assay) => assay.tissues);
    return {
      tissues,
      pictures: {
        antibodyId,
        crops: assays.flatMap(({ crops }) => crops),
        rest: tissues.flatMap(({ samples }) => samples),
      },
    };
  };
  const tissue = read('tissue');
  const cells = humanCellAssays(antibody).map((assay) => readCellPictures(assay, antibodyId));
  const panels = antibody
    .all('multiplexExpression')
    .map((assay) => readMultiplexPictures(assay, antibodyId, spell));
  return {
    tissues: tissue.tissues,
    tissue: tissue.pictures,
    cancer: read('cancer').pictures,
    cell: {
      antibodyId,
      crops: cells.flatMap(({ crops }) => crops),
      rest: cells.flatMap(({ fields }) => fields),
    },
    multiplex: {
      antibodyId,
      crops: panels.flatMap(({ crops }) => crops),
      rest: panels.flatMap(({ samples }) => samples),
    },
    blot: {
      antibodyId,
      crops: [],
      rest: antibody.all('westernBlot').flatMap((blot) => readBlot(blot, antibodyId)),
    },
  };
}

function readBlot(blot: RecordElement, antibodyId: string): PictureRef[] {
  const lanes = blot
    .all('blotLanes')
    .flatMap((list) => list.all('lane'))
    .flatMap((lane) => lane.attribute('laneContent') ?? []);
  return blot.all('image').flatMap((image) => {
    const url = image.textOf('imageUrl');
    if (!url) return [];
    return [
      {
        antibodyId,
        kind: 'western_blot',
        name: antibodyId,
        representative: false,
        // The record lists the medium copy on the host of the release, which redirects.
        url: url
          .replace(/^https:\/\/v\d+\.proteinatlas\.org(?=\/)/, ATLAS_ORIGIN)
          .replace(/_medium(?=\.\w+$)/, ''),
        view: 'whole',
        lanes,
        ...given({
          reliability: verdictOf(blot),
          caption: blot.first('verification')?.attribute('description'),
        }),
      },
    ];
  });
}
