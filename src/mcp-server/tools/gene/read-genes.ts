/**
 * @fileoverview Reads genes with their sections: one search for every profile, a
 * record for each gene with sections, and the partner file.
 * @module mcp-server/tools/gene/read-genes
 */

import { settleParts } from '@/mcp-server/shared/settle-parts.js';
import { readGeneRecord } from '@/services/atlas/gene-record.js';
import { readGenes } from '@/services/atlas/search-api.js';
import type { GeneRecord, SearchRow } from '@/services/atlas/types.js';
import { useFile } from '@/services/index/index-store.js';
import type { IndexReader } from '@/services/index/types.js';
import type { GeneEntry, RequestScope } from '@/services/vocabulary/types.js';
import type { GeneSection, SectionFailure } from './gene-output.js';
import { PROFILE_COLUMNS } from './gene-profile.js';
import type { RecordSection } from './gene-sections.js';

/** One request answers all profiles. Each gene's record is a request of its own. */
export const MAX_GENES_WITH_SECTIONS = 5;

type Part =
  | { readonly kind: 'partners' }
  | { readonly kind: 'profiles' }
  | { readonly ensemblId: string; readonly kind: 'record' };

export interface GenesRead {
  readonly failures: readonly SectionFailure[];
  readonly partners?: IndexReader<'interaction_consensus'>;
  /** By Ensembl ID, for the genes whose record was asked for and could be read. */
  readonly records: ReadonlyMap<string, GeneRecord>;
  /** By Ensembl ID. A gene HPA no longer holds is missing. */
  readonly rows: ReadonlyMap<string, SearchRow>;
}

/**
 * @param detailed The genes to read sections for.
 * @throws {McpError} when the profiles can't be read. A failed section doesn't stop the rest.
 */
export async function readGeneParts(
  scope: RequestScope,
  genes: readonly GeneEntry[],
  detailed: readonly GeneEntry[],
  sections: readonly GeneSection[],
): Promise<GenesRead> {
  if (genes.length === 0) return { rows: new Map(), records: new Map(), failures: [] };
  const recordSections = sections.filter(isRecordSection);
  const parts: Part[] = [
    { kind: 'profiles' },
    ...(recordSections.length > 0
      ? detailed.map(({ ensemblId }) => ({ kind: 'record' as const, ensemblId }))
      : []),
    ...(sections.includes('interactions') ? [{ kind: 'partners' as const }] : []),
  ];

  const profiles = readGenes(
    scope,
    genes.map(({ ensemblId }) => ensemblId),
    PROFILE_COLUMNS,
  );
  const records = new Map<string, GeneRecord>();
  let partners: GenesRead['partners'];
  const { failed } = await settleParts(scope, parts, async (part) => {
    switch (part.kind) {
      case 'profiles':
        await profiles;
        break;
      case 'record':
        records.set(part.ensemblId, await readGeneRecord(scope, part.ensemblId));
        break;
      case 'partners':
        partners = await useFile(scope, 'interaction_consensus');
        break;
    }
  });

  // Throws when the profiles failed and a section didn't: there is nothing to put it in.
  const rows = await profiles;
  return {
    rows,
    records,
    ...(partners && { partners }),
    failures: failed.flatMap(({ part, reason, retryAfter }) =>
      missingSections(part, detailed, recordSections)
        // Listed as not found instead.
        .filter(({ ensembl_id }) => rows.has(ensembl_id))
        .map((missing) => ({
          ...missing,
          reason,
          ...(retryAfter !== undefined && { retry_after: retryAfter }),
        })),
    ),
  };
}

export const isRecordSection = (section: GeneSection): section is RecordSection =>
  section !== 'interactions';

function missingSections(
  part: Part,
  detailed: readonly GeneEntry[],
  recordSections: readonly RecordSection[],
): Pick<SectionFailure, 'ensembl_id' | 'section'>[] {
  switch (part.kind) {
    case 'profiles':
      return [];
    case 'record':
      return recordSections.map((section) => ({ ensembl_id: part.ensemblId, section }));
    case 'partners':
      return detailed.map(({ ensemblId }) => ({ ensembl_id: ensemblId, section: 'interactions' }));
  }
}
