/**
 * @fileoverview Downloads what a snapshot is built from: the home page, which
 * states the release too, the column list, and the table of all genes.
 * @module services/vocabulary/snapshot-sources
 */

import type { RequestContext } from '@cyanheads/mcp-ts-core/utils';
import type { CallBudget } from '@/services/atlas/call-budget.js';
import { ATLAS_ORIGIN, atlasGet } from '@/services/atlas/http-client.js';
import { expandZipMember, readZipMember } from '@/services/index/zip-reader.js';
import type { SnapshotSources } from './types.js';

/** The gene table expands to 45 MB. */
const MAX_TABLE_BYTES = 200_000_000;

export async function fetchHomePage(budget: CallBudget, context: RequestContext): Promise<string> {
  return (await atlasGet(`${ATLAS_ORIGIN}/`, 'page', budget, context)).body;
}

/**
 * The two downloads a snapshot needs beside the home page. They run one after the
 * other, which leaves a request slot to the calls that go on meanwhile.
 *
 * @throws {McpError} as `atlasGet` does.
 * @throws {FileRefused} when the gene table's archive is damaged.
 */
export async function fetchTables(
  budget: CallBudget,
  context: RequestContext,
): Promise<Pick<SnapshotSources, 'dataAccessHtml' | 'geneTable'>> {
  const page = await atlasGet(`${ATLAS_ORIGIN}/about/help/dataaccess`, 'page', budget, context);
  const archive = await atlasGet(
    `${ATLAS_ORIGIN}/download/proteinatlas.tsv.zip`,
    'file',
    budget,
    context,
  );
  return { dataAccessHtml: page.body, geneTable: await expandTable(archive.body) };
}

async function expandTable(archive: Uint8Array): Promise<string> {
  const decoder = new TextDecoder();
  const parts: string[] = [];
  for await (const piece of expandZipMember(readZipMember(archive), MAX_TABLE_BYTES)) {
    parts.push(decoder.decode(piece, { stream: true }));
  }
  parts.push(decoder.decode());
  return parts.join('');
}
