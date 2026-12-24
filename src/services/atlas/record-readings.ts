/**
 * @fileoverview HPA's staining readings in a gene record and the donors behind them,
 * with names and levels spelled as the search API spells them.
 * @module services/atlas/record-readings
 */

import { given } from '@/utils/given.js';
import type { RecordElement } from './record-xml.js';
import type { CellTypeReading } from './types.js';

/** A cell type as the search API spells it: the record capitalizes every one. */
export type SpellCellType = (name: string) => string;

/** The record writes `Skin 1` for the first of two samples HPA read of one tissue. */
export const plainTissueName = (name: string): string => name.toLowerCase().replace(/ [12]$/, '');

/** 1 for `Skin 1`. Undefined for a tissue HPA read once. */
export const sampleNumber = (name: string): 1 | 2 | undefined =>
  name.endsWith(' 1') ? 1 : name.endsWith(' 2') ? 2 : undefined;

type Staining = Pick<CellTypeReading, 'intensity' | 'level' | 'location' | 'quantity'>;

/** The reading of a cell type in normal tissue, or of one patient's tumor. */
export function readStaining(element: RecordElement): Staining {
  const levels = new Map(
    element.all('level').map((level) => [level.attribute('type'), level.text?.toLowerCase()]),
  );
  return given({
    // Rows such as `enterocytes - Gradient` say which way staining rises, in place of a level.
    level: levels.get('staining') ?? levels.get('gradient'),
    intensity: levels.get('intensity'),
    quantity: element.textOf('quantity')?.toLowerCase(),
    location: element.textOf('location')?.toLowerCase(),
  });
}

/** The cell types HPA read in one normal tissue. */
export const readCellTypes = (tissue: RecordElement, spell: SpellCellType): CellTypeReading[] =>
  tissue.all('tissueCell').flatMap((cell) => {
    const name = cell.textOf('cellType');
    return name ? [{ cellType: spell(name), ...readStaining(cell) }] : [];
  });

/** Who a sample came from, as HPA publishes it. */
export const readDonor = (patient: RecordElement) =>
  given({
    sex: patient.textOf('sex'),
    age: patient.textOf('age'),
    patientId: patient.textOf('patientId'),
  });

/** The verdict on an antibody in one assay, such as enhanced or uncertain. */
export const verdictOf = (assay: RecordElement | undefined): string | undefined =>
  assay?.textOf('verification');
