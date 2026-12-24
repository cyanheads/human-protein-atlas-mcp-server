/**
 * @fileoverview HPA's search API: which genes match, and their columns.
 * @module services/atlas/search-api
 */

import { McpError, validationError } from '@cyanheads/mcp-ts-core/errors';
import type { Clause, ColumnId, RequestScope } from '@/services/vocabulary/types.js';
import { upstreamChanged } from './failures.js';
import { atlasGet } from './http-client.js';
import { cached } from './response-cache.js';
import { joinRows } from './search-rows.js';
import { geneSearch, type SplitSearch, searchUrl, splitSearch } from './search-url.js';
import type { SearchJsonRow, SearchRow } from './types.js';

/** The Ensembl ID, in every request so that its parts can be joined. */
const ID_COLUMN: ColumnId = 'eg';

/** Say who the gene is. The rest of a table is worth nothing without another column. */
const IDENTITY_COLUMNS: ReadonlySet<ColumnId> = new Set([ID_COLUMN, 'g']);

/** Every gene the clauses match, in HPA's order. No clause reads every gene. */
export async function searchGenes(
  scope: RequestScope,
  clauses: readonly Clause[],
  columns: readonly ColumnId[],
): Promise<readonly SearchRow[]> {
  try {
    return await search(
      scope,
      clauses.map(({ text }) => text),
      columns,
    );
  } catch (error) {
    throw refusal(error, clauses);
  }
}

/** Columns of known genes, by Ensembl ID. A gene HPA no longer holds is missing from the map. */
export async function readGenes(
  scope: RequestScope,
  ensemblIds: readonly string[],
  columns: readonly ColumnId[],
): Promise<ReadonlyMap<string, SearchRow>> {
  if (ensemblIds.length === 0) return new Map();
  const rows = await search(scope, [geneSearch(ensemblIds)], columns);
  const byId = new Map(rows.map((row) => [row.ensemblId, row]));
  // A gene of this release is only gone when the release is no longer the one HPA serves.
  if (ensemblIds.some((id) => !byId.has(id) && scope.snapshot.genes.has(id))) {
    await scope.confirmRelease();
  }
  return byId;
}

/** Whether {@link readGenes} needs one request for these columns, or several. */
export function fitsOneRequest(
  ensemblIds: readonly string[],
  columns: readonly ColumnId[],
): boolean {
  const { searches, columnGroups } = split([geneSearch(ensemblIds)], columns);
  return searches.length === 1 && columnGroups.length === 1;
}

/** How many genes one clause matches alone. */
export async function countMatches(scope: RequestScope, clause: Clause): Promise<number> {
  const [text = clause.text] = split([clause.text], [ID_COLUMN]).searches;
  const url = searchUrl(text, [ID_COLUMN]);
  try {
    return await cached(scope, `count ${url}`, async (budget) => {
      const { body, bytes } = await atlasGet(url, 'count', budget, scope.ctx);
      return { value: body, bytes };
    });
  } catch (error) {
    throw refusal(error, [clause]);
  }
}

/** Sends a search in as many parts as its length needs, and joins them. */
async function search(
  scope: RequestScope,
  texts: readonly string[],
  columns: readonly ColumnId[],
): Promise<readonly SearchRow[]> {
  const { snapshot } = scope;
  // A column this release doesn't have is left out of the request and reported.
  const headersOf = new Map(
    [ID_COLUMN, ...columns].map((id) => [id, snapshot.columns.get(id) ?? []]),
  );
  const unknown = [...headersOf].flatMap(([id, headers]) => (headers.length > 0 ? [] : [id]));
  const known = [...headersOf.keys()].filter((id) => id === ID_COLUMN || !unknown.includes(id));

  const { searches, columnGroups } = split(texts, known);
  const groups = await Promise.all(
    columnGroups.map(async (group) => {
      const parts = await Promise.all(searches.map((text) => readRows(scope, text, group)));
      return parts.flat();
    }),
  );
  const { rows, missing } = joinRows(groups, headersOf);
  reportMissing(scope, headersOf, unknown, missing);
  return rows;
}

function readRows(
  scope: RequestScope,
  text: string,
  columns: readonly ColumnId[],
): Promise<readonly SearchJsonRow[]> {
  const url = searchUrl(text, columns);
  const kind = text === '' ? 'genome' : 'search';
  return cached(
    scope,
    url,
    async (budget) => {
      const { body, bytes } = await atlasGet(url, kind, budget, scope.ctx);
      return { value: body, bytes };
    },
    // Every gene takes about 15 seconds, so a caller that ran out of time finds it on the next call.
    { lasting: kind === 'genome' },
  );
}

function split(texts: readonly string[], columns: readonly ColumnId[]): SplitSearch {
  const parts = splitSearch(texts, columns, ID_COLUMN);
  if (parts) return parts;
  throw validationError(
    'These filters make a longer search than the Human Protein Atlas accepts. Shorten advanced_query or remove filters, then repeat the call.',
    { reason: 'query_refused' },
  );
}

/**
 * Tells the caller which columns HPA no longer has.
 *
 * @throws {McpError} `upstream_changed` when that is all of them.
 */
function reportMissing(
  scope: RequestScope,
  headersOf: ReadonlyMap<ColumnId, readonly string[]>,
  unknown: readonly ColumnId[],
  missing: readonly string[],
): void {
  if (unknown.length === 0 && missing.length === 0) return;
  const gone = new Set(missing);
  const values = [...headersOf].filter(([id]) => !IDENTITY_COLUMNS.has(id));
  if (values.length > 0 && values.every(([, headers]) => headers.every((name) => gone.has(name)))) {
    throw upstreamChanged(
      'The Human Protein Atlas no longer sends any of the columns this needs.',
      {
        missing: [...unknown, ...missing],
      },
    );
  }
  const names = [...unknown, ...missing];
  scope.ctx.log.warning('Search columns are missing.', { missing: names });
  const notice = `The Human Protein Atlas no longer sends ${names.map((name) => `"${name}"`).join(', ')}, so this answer lacks it.`;
  if (!scope.notices.includes(notice)) scope.notices.push(notice);
}

/** HPA's 400 is the caller's to fix only when they wrote part of the search themselves. */
function refusal(error: unknown, clauses: readonly Clause[]): unknown {
  const isRefused =
    error instanceof McpError &&
    error.data?.reason === 'upstream_changed' &&
    error.data.status === 400;
  if (!isRefused || !clauses.some(({ filter }) => filter === 'advanced_query')) return error;
  return validationError(
    'The Human Protein Atlas refused this search (HTTP 400): it does not accept advanced_query as written, or too many genes match. Remove advanced_query or add a filter that narrows it, then repeat the call.',
    { reason: 'query_refused' },
    { cause: error },
  );
}
