/**
 * @fileoverview Joins the parts of a search into one row per gene, and finds the
 * columns HPA left out.
 * @module services/atlas/search-rows
 */

import type { ColumnId } from '@/services/vocabulary/types.js';
import { upstreamChanged } from './failures.js';
import type { ColumnValue, SearchJsonRow, SearchRow } from './types.js';

const ID_HEADER = 'Ensembl';

/** Where a header's values are: which group of columns, and its key as HPA sent it. */
interface Slot {
  readonly group: number;
  readonly key: string;
}

/** The columns that were asked for, shared by all rows of a search. */
interface Layout {
  readonly headersOf: ReadonlyMap<ColumnId, readonly string[]>;
  /** By trimmed header. Undefined for one HPA didn't send. */
  readonly slots: ReadonlyMap<string, Slot | undefined>;
}

class JoinedRow implements SearchRow {
  readonly ensemblId: string;
  readonly #layout: Layout;
  /** The gene's row in each group of columns. */
  readonly #parts: readonly SearchJsonRow[];

  constructor(ensemblId: string, layout: Layout, parts: readonly SearchJsonRow[]) {
    this.ensemblId = ensemblId;
    this.#layout = layout;
    this.#parts = parts;
  }

  get(column: ColumnId): ColumnValue {
    const headers = this.#layout.headersOf.get(column);
    if (!headers) throw new Error(`Column ${column} was not requested.`);
    // This release has no such column.
    if (headers.length === 0) return null;
    const [header, ...more] = headers;
    if (header === undefined || more.length > 0) {
      throw new Error(`Column ${column} stands for ${headers.length} headers. Read them by name.`);
    }
    return this.read(header);
  }

  has(column: ColumnId): boolean {
    const { headersOf, slots } = this.#layout;
    return (headersOf.get(column) ?? []).some((header) => slots.get(header) !== undefined);
  }

  read(header: string): ColumnValue {
    const { slots } = this.#layout;
    if (!slots.has(header)) throw new Error(`Column "${header}" was not requested.`);
    const slot = slots.get(header);
    return slot ? (this.#parts[slot.group]?.[slot.key] ?? null) : null;
  }
}

export interface JoinedRows {
  /** Requested headers HPA didn't send, trimmed. */
  readonly missing: readonly string[];
  readonly rows: readonly SearchRow[];
}

/**
 * @param groups Rows for each group of columns, all for the same search.
 * @param headersOf Headers behind each requested column. Empty for a column the release doesn't have.
 * @throws {McpError} `upstream_changed` when rows can't be told apart or matched up.
 */
export function joinRows(
  groups: readonly (readonly SearchJsonRow[])[],
  headersOf: Layout['headersOf'],
): JoinedRows {
  const [first = [], ...others] = groups;
  if (others.some((rows) => rows.length !== first.length)) throw partsDiffer();
  if (first.length === 0) return { rows: [], missing: [] };

  const sent = new Map<string, Slot>();
  for (const [group, [sample = {}]] of groups.entries()) {
    // Every row of an answer has the same keys. Some end in a space.
    for (const key of Object.keys(sample)) sent.set(key.trim(), { group, key });
  }
  const slots = new Map<string, Slot | undefined>();
  for (const header of [...headersOf.values()].flat()) slots.set(header, sent.get(header));

  const layout: Layout = { headersOf, slots };
  const [idsOfFirst = [], ...idsOfOthers] = groups.map(geneIds);
  const byGene = others.map(
    (rows, group) => new Map(rows.map((row, at) => [idsOfOthers[group]?.[at], row])),
  );
  return {
    missing: [...slots].flatMap(([header, slot]) => (slot ? [] : [header])),
    rows: idsOfFirst.map((ensemblId, at) => {
      const parts = byGene.map((rows) => {
        const part = rows.get(ensemblId);
        if (!part) throw partsDiffer();
        return part;
      });
      return new JoinedRow(ensemblId, layout, [first[at] ?? {}, ...parts]);
    }),
  };
}

/** The gene of each row, in order. */
function geneIds(rows: readonly SearchJsonRow[]): string[] {
  const key = Object.keys(rows[0] ?? {}).find((header) => header.trim() === ID_HEADER);
  return rows.map((row) => {
    const id = key === undefined ? undefined : row[key];
    if (typeof id === 'string' && id !== '') return id;
    throw upstreamChanged('The Human Protein Atlas sent search results without gene IDs.');
  });
}

const partsDiffer = () =>
  upstreamChanged('The Human Protein Atlas answered two parts of one search with different genes.');
