/**
 * @fileoverview Reads each kind of cancer evidence for a list of genes. Survival and
 * RNA share one search, the other two have a data file each, and a kind that can't be
 * read doesn't stop the others. The staining also takes the record of each gene, which
 * has the antibodies.
 * @module mcp-server/tools/cancer/read-evidence
 */

import { classColumns, type GeneClass, readClass } from '@/mcp-server/shared/gene-classes.js';
import { type PartFailure, settleDetails, settleParts } from '@/mcp-server/shared/settle-parts.js';
import { upstreamChanged } from '@/services/atlas/failures.js';
import { readGeneRecord } from '@/services/atlas/gene-record.js';
import { readGenes } from '@/services/atlas/search-api.js';
import type { SearchRow } from '@/services/atlas/types.js';
import type { Evidence, EvidencePlan } from '@/services/cancer/evidence-plan.js';
import {
  readSurvival,
  readTumorChanges,
  readTumorStaining,
  type Survival,
  survivalCohorts,
  type TumorChanges,
  type TumorStaining,
} from '@/services/cancer/gene-evidence.js';
import { useFile } from '@/services/index/index-store.js';
import type { ColumnId, RequestScope } from '@/services/vocabulary/types.js';

/** What was read, by Ensembl ID. A kind that wasn't read is absent. */
export interface EvidenceByGene {
  readonly rna?: ReadonlyMap<string, GeneClass>;
  readonly staining?: ReadonlyMap<string, TumorStaining>;
  readonly survival?: ReadonlyMap<string, Survival>;
  readonly tumor_vs_normal?: ReadonlyMap<string, TumorChanges>;
}

export interface EvidenceReading {
  /** Genes of the snapshot that HPA's search no longer returns. */
  readonly dropped: ReadonlySet<string>;
  readonly evidence: EvidenceByGene;
  readonly failed: readonly PartFailure<Evidence>[];
  /** Genes, by Ensembl ID, with staining whose antibodies could not be read. */
  readonly withoutAntibodies: readonly PartFailure<string>[];
}

/** @throws {McpError} the first failure when no kind of evidence could be read. */
export async function readEvidence(
  scope: RequestScope,
  ensemblIds: readonly string[],
  plan: EvidencePlan,
): Promise<EvidenceReading> {
  if (ensemblIds.length === 0) {
    return { evidence: {}, failed: [], dropped: new Set(), withoutAntibodies: [] };
  }

  const cohorts = plan.evidence.includes('survival') ? survivalCohorts(plan.tcga) : [];
  const survivalColumns = cohorts.map(({ column }) => column);
  const rnaColumns = plan.evidence.includes('rna') ? classColumns('cancer_rna') : [];
  let search: Promise<ReadonlyMap<string, SearchRow>> | undefined;
  /**
   * @param needed The columns of one kind.
   * @throws {McpError} `upstream_changed` when HPA sent none of them, which would read
   *   as a gene without values.
   */
  const readRows = async (needed: readonly ColumnId[]) => {
    search ??= readGenes(scope, ensemblIds, [...survivalColumns, ...rnaColumns]);
    const rows = await search;
    const [row] = rows.values();
    if (row && !needed.some((column) => row.has(column))) {
      throw upstreamChanged(
        'The Human Protein Atlas no longer sends any of the columns this needs.',
      );
    }
    return rows;
  };
  const readEach = <T>(read: (id: string) => T): ReadonlyMap<string, T> =>
    new Map(ensemblIds.map((id) => [id, read(id)]));

  let withoutAntibodies: EvidenceReading['withoutAntibodies'] = [];
  const readers: Record<Evidence, () => Promise<EvidenceByGene>> = {
    survival: async () => ({
      survival: mapRows(await readRows(survivalColumns), (row) => readSurvival(row, cohorts)),
    }),
    rna: async () => ({
      rna: mapRows(await readRows(rnaColumns), (row) => readClass(row, 'cancer_rna')),
    }),
    tumor_vs_normal: async () => {
      const file = await useFile(scope, 'cancer_cptac');
      return { tumor_vs_normal: readEach((id) => readTumorChanges(file.changes(id), plan.cptac)) };
    },
    staining: async () => {
      const file = await useFile(scope, 'cancer_data');
      const stained = ensemblIds.filter((id) =>
        file.staining(id).some(({ cancer }) => plan.staining.includes(cancer)),
      );
      const records = await settleDetails(scope, stained, (id) => readGeneRecord(scope, id));
      withoutAntibodies = records.failed;
      return {
        staining: readEach((id) =>
          readTumorStaining(file.staining(id), plan.staining, records.done.get(id)?.antibodies),
        ),
      };
    },
  };
  const { done, failed } = await settleParts(scope, plan.evidence, (part) => readers[part]());

  const rows = done.has('survival') || done.has('rna') ? await search : undefined;
  return {
    evidence: [...done.values()].reduce<EvidenceByGene>(
      (all, kind) => Object.assign(all, kind),
      {},
    ),
    failed,
    dropped: new Set(rows && ensemblIds.filter((id) => !rows.has(id))),
    withoutAntibodies,
  };
}

const mapRows = <T>(
  rows: ReadonlyMap<string, SearchRow>,
  read: (row: SearchRow) => T,
): ReadonlyMap<string, T> => new Map(Array.from(rows, ([id, row]) => [id, read(row)]));
