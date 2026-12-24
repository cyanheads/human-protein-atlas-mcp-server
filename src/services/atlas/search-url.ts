/**
 * @fileoverview Addresses of the search API, and how one search is split to stay
 * inside the length HPA accepts.
 * @module services/atlas/search-url
 */

import type { ColumnId } from '@/services/vocabulary/types.js';
import { ATLAS_ORIGIN } from './http-client.js';

/** HPA refuses an address of 9,700 bytes (HTTP 414), and takes no POST. */
const MAX_URL_BYTES = 8000;

const MAX_GENES_PER_SEARCH = 400;

/** Room kept for columns when genes have to share an address with them. */
const COLUMN_RESERVE_BYTES = 1400;

const GENE_FIELD = 'external_id:';

const AND = ' AND ';

/** `:`, `;`, and `,` are HPA's own syntax, and an escaped one takes three times the room. */
const encode = (text: string): string =>
  encodeURIComponent(text).replaceAll('%3A', ':').replaceAll('%3B', ';').replaceAll('%2C', ',');

const joinColumns = (columns: readonly ColumnId[]): string => columns.map(encode).join(',');

/** An empty search reads every gene. */
export const searchUrl = (search: string, columns: readonly ColumnId[]): string =>
  `${ATLAS_ORIGIN}/api/search_download.php?search=${encode(search)}&format=json&columns=${joinColumns(columns)}&compress=no`;

const ROOM_BYTES = MAX_URL_BYTES - searchUrl('', []).length;

/** One search in parts: every search is sent once with every group of columns. */
export interface SplitSearch {
  readonly columnGroups: readonly (readonly ColumnId[])[];
  readonly searches: readonly string[];
}

/**
 * Splits a search by columns first, then by genes.
 *
 * @param texts Clauses as HPA takes them, joined here by AND.
 * @param key The column that joins the parts of a row again. It is in every group.
 * @returns undefined when the clauses alone are longer than HPA accepts.
 */
export function splitSearch(
  texts: readonly string[],
  columns: readonly ColumnId[],
  key: ColumnId,
): SplitSearch | undefined {
  const geneText = texts.find((text) => text.startsWith(GENE_FIELD));
  const geneIds = geneText?.slice(GENE_FIELD.length).split(',') ?? [];
  const others = texts.filter((text) => text !== geneText);
  const otherBytes = encode(others.join(AND)).length;
  const wanted = [key, ...columns.filter((column) => column !== key)];
  // A column that doesn't fit beside the key can't be asked for at all.
  const widest = Math.max(...wanted.map((column) => joinColumns([key, column]).length));

  if (!geneText) {
    const room = ROOM_BYTES - otherBytes;
    if (room < widest) return;
    return { searches: [others.join(AND)], columnGroups: groupColumns(wanted, key, room) };
  }

  // Each with the comma after it. In advanced_query a caller can write any text for an ID.
  const idBytes = Math.max(...geneIds.map((id) => encode(id).length)) + 1;
  const fixed = otherBytes + encode(others.length > 0 ? AND + GENE_FIELD : GENE_FIELD).length;
  const reserve = Math.max(widest, Math.min(joinColumns(wanted).length, COLUMN_RESERVE_BYTES));
  const perSearch = Math.min(
    MAX_GENES_PER_SEARCH,
    Math.floor((ROOM_BYTES - fixed - reserve) / idBytes),
  );
  if (perSearch < 1) return;
  const searches: string[] = [];
  for (let at = 0; at < geneIds.length; at += perSearch) {
    searches.push([...others, geneSearch(geneIds.slice(at, at + perSearch))].join(AND));
  }
  const longest = Math.min(perSearch, geneIds.length) * idBytes;
  return { searches, columnGroups: groupColumns(wanted, key, ROOM_BYTES - fixed - longest) };
}

/** The clause that matches genes by Ensembl ID. */
export const geneSearch = (ensemblIds: readonly string[]): string =>
  `${GENE_FIELD}${ensemblIds.join(',')}`;

function groupColumns(
  columns: readonly ColumnId[],
  key: ColumnId,
  roomBytes: number,
): ColumnId[][] {
  const groups: ColumnId[][] = [];
  let group: ColumnId[] = [];
  let bytes = 0;
  for (const column of columns) {
    const added = encode(column).length + 1;
    if (group.length > 0 && bytes + added - 1 > roomBytes) {
      groups.push(group);
      group = [key];
      bytes = encode(key).length + 1;
    }
    group.push(column);
    bytes += added;
  }
  groups.push(group);
  return groups;
}
