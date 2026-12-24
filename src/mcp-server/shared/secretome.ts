/**
 * @fileoverview Where HPA places a secreted protein and what it does there, from a
 * search row.
 * @module mcp-server/shared/secretome
 */

import { textOf } from '@/services/atlas/column-values.js';
import { given } from '@/services/atlas/record-xml.js';
import type { SearchRow } from '@/services/atlas/types.js';
import type { ColumnId, Snapshot } from '@/services/vocabulary/types.js';

/** Stands for a location and a function, so a row is read by header. */
export const SECRETOME_COLUMN: ColumnId = 'secl';

export interface Secretome {
  readonly function?: string;
  readonly location?: string;
}

/** @param row Has {@link SECRETOME_COLUMN}. */
export function readSecretome({ columns }: Snapshot, row: SearchRow): Secretome {
  const headers = columns.get(SECRETOME_COLUMN);
  // A release can lack a header, and one that wasn't requested can't be read.
  const read = (header: string) =>
    headers?.includes(header) ? textOf(row.read(header)) : undefined;
  return given({
    function: read('Secretome function'),
    location: read('Secretome location'),
  });
}
