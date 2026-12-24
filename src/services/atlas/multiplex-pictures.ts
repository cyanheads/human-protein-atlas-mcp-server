/**
 * @fileoverview Multiplex pictures listed in a gene record: tissue stained with the
 * gene's antibody and with markers that tell its cell types apart.
 * @module services/atlas/multiplex-pictures
 */

import { given } from '@/utils/given.js';
import { plainTissueName, readDonor, type SpellCellType } from './record-readings.js';
import type { RecordElement } from './record-xml.js';
import type { CellTypeReading, ChannelFile, PictureRef } from './types.js';

/** What the record calls the stain of the gene's own antibody. */
const ANTIBODY = 'Antibody';

/** One antibody's crops chosen by HPA, and its samples by tissue, panel, and patient. */
export function readMultiplexPictures(
  assay: RecordElement,
  antibodyId: string,
  spell: SpellCellType,
) {
  // An antibody can have two panels for one tissue, so a crop is matched inside its own.
  const panels = assay.all('data').map((data) => readPanel(data, antibodyId, spell));
  return {
    crops: panels.flatMap(({ crops }) => crops),
    samples: panels.flatMap(({ samples }) => samples),
  };
}

type Stains = ReadonlyMap<string, Omit<ChannelFile, 'url'>>;

function readPanel(data: RecordElement, antibodyId: string, spell: SpellCellType) {
  const tissue = data.textOf('tissue');
  const panel = data.first('panel');
  if (!(tissue && panel)) return { crops: [], samples: [] };

  const cellTypes = data.all('cellType').flatMap((cell): CellTypeReading[] => {
    const name = cell.attribute('name');
    if (!name) return [];
    return [
      {
        cellType: spell(name),
        ...given({ overlap: cell.attribute('overlap'), location: cell.textOf('location') }),
      },
    ];
  });
  const about = {
    antibodyId,
    kind: 'multiplex',
    name: plainTissueName(tissue),
    cellTypes,
    ...given({ panel: panel.attribute('name') }),
  } as const;

  const stains = readStains(panel, new Set(cellTypes.map(({ cellType }) => cellType)), spell);
  const caption = data.textOf('summary');
  const samples = data.all('patient').flatMap((patient) => {
    const donor = readDonor(patient);
    return patient.all('image').flatMap((image): PictureRef[] => {
      const channelFiles = readFiles(image, stains);
      // There is no file with every color, so the antibody's stands for the sample.
      const shown = channelFiles.find(({ marks }) => marks === ANTIBODY);
      if (!shown) return [];
      const { url, ...channel } = shown;
      return [
        {
          ...about,
          url,
          channelFiles,
          channels: [channel],
          patient: donor,
          representative: false,
          view: 'whole',
          ...given({ caption }),
        },
      ];
    });
  });

  const crops = data.all('image').flatMap((image): PictureRef[] => {
    const url = image.textOf('imageUrl');
    if (!url) return [];
    // `20467532_2C_3_6_3986_200x200.jpg` is cut from the files `20467532_2C_<channel>.jpg`.
    const source = samples.find((sample) => url.startsWith(sample.url.replace(/\d+\.\w+$/, '')));
    const shown = image.textOf('selectedChannels')?.split(/\s+/) ?? [];
    return [
      {
        ...about,
        url,
        channels: shown.flatMap((number) => stains.get(number) ?? []),
        representative: true,
        view: 'crop',
        ...given({
          caption: image.attribute('description'),
          channelFiles: source?.channelFiles,
          patient: source?.patient,
        }),
      },
    ];
  });
  return { crops, samples };
}

/** The color and target of each channel, by its number. */
function readStains(
  panel: RecordElement,
  cellTypes: ReadonlySet<string>,
  spell: SpellCellType,
): Stains {
  const stains = new Map<string, Omit<ChannelFile, 'url'>>();
  for (const channel of panel.all('channel')) {
    const number = channel.attribute('number');
    const color = channel.attribute('color');
    const target = channel.text;
    if (!(number && color && target)) continue;
    // The record writes `PP cells` here and `Pp cells` in the readings.
    const cellType = spell(target);
    stains.set(number, { color, marks: cellTypes.has(cellType) ? cellType : target });
  }
  return stains;
}

const readFiles = (image: RecordElement, stains: Stains): ChannelFile[] =>
  image.all('imageUrl').flatMap((file) => {
    const stain = stains.get(file.attribute('channel') ?? '');
    const url = file.text;
    return stain && url ? [{ ...stain, url }] : [];
  });
