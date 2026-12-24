/**
 * @fileoverview A gene's XML record, reduced to the parts the tools use.
 * @module services/atlas/gene-record
 */

import { notFound } from '@cyanheads/mcp-ts-core/errors';
import type { NameList, RequestScope } from '@/services/vocabulary/types.js';
import { reasonOf } from './failures.js';
import { ATLAS_ORIGIN, atlasGet } from './http-client.js';
import { parseGeneRecord } from './record-parser.js';
import type { SpellCellType } from './record-readings.js';
import { cached } from './response-cache.js';
import type { GeneRecord } from './types.js';

/**
 * Reads one gene, from memory when it was read before.
 *
 * @throws {McpError} `gene_not_found` when this release has no such gene.
 * @throws {ReleaseChanged} when HPA answers from another release than the scope's.
 */
export async function readGeneRecord(scope: RequestScope, ensemblId: string): Promise<GeneRecord> {
  let record: GeneRecord;
  try {
    record = await loadRecord(scope, ensemblId);
  } catch (error) {
    if (reasonOf(error) !== 'gene_not_found') throw error;
    // The gene can be missing because HPA has moved on since the snapshot was made.
    await scope.confirmRelease();
    throw notFound(
      `The Human Protein Atlas has no record of ${ensemblId}. Find the gene by name first.`,
      { reason: 'gene_not_found', ensemblId },
      { cause: error },
    );
  }
  if (record.majorVersion !== scope.release.version.split('.')[0]) await scope.confirmRelease();
  return record;
}

const loadRecord = (scope: RequestScope, ensemblId: string): Promise<GeneRecord> =>
  cached(
    scope,
    `record ${ensemblId}`,
    async (budget) => {
      const url = `${ATLAS_ORIGIN}/${ensemblId}.xml`;
      const { body, bytes } = await atlasGet(url, 'xml', budget, scope.ctx);
      const spell = spelledLike(scope.snapshot.names.stainedCellTypes);
      return { value: parseGeneRecord(body, spell), bytes };
    },
    { store: 'gene_records' },
  );

/**
 * Spells a cell type as the search API does, so that the two can be compared: in
 * lower case, except for names such as `Purkinje cells`. What follows the name, as
 * in `enterocytes - Microvilli`, is spelled alike in both.
 */
const spelledLike =
  (names: NameList): SpellCellType =>
  (name) => {
    const [cellType = '', ...structure] = name.split(' - ');
    const found = names.find(cellType);
    const spelled = found && found.how !== 'alias' ? found.entry.value : cellType.toLowerCase();
    return [spelled, ...structure].join(' - ');
  };
