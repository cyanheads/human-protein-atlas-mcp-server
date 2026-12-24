/**
 * @fileoverview The optional sections of a gene, from its record and the partner file.
 * @module mcp-server/tools/gene/gene-sections
 */

import { given } from '@/services/atlas/record-xml.js';
import type { AntibodyRecord, GeneRecord } from '@/services/atlas/types.js';
import type { InteractionPartner } from '@/services/index/types.js';
import { otherTargets } from '@/services/vocabulary/antibody-targets.js';
import type { GeneEntry, Snapshot } from '@/services/vocabulary/types.js';
import type { GeneProfile, GeneSection } from './gene-output.js';

/** Sections read from a gene's record. The rest is in the partner file. */
export type RecordSection = Exclude<GeneSection, 'interactions'>;
type RecordSections = Partial<Pick<GeneProfile, RecordSection>>;

/** @param sections Only these are in the result. One with nothing to report is there, and empty. */
export function describeRecord(
  snapshot: Snapshot,
  gene: GeneEntry,
  record: GeneRecord,
  sections: readonly RecordSection[],
): RecordSections {
  const describe: { readonly [K in RecordSection]: () => Required<RecordSections>[K] } = {
    staining: () => {
      const { cancerSummary, reliability, reliabilityBasis, summary } = record.staining ?? {};
      return given({
        summary,
        reliability,
        reliability_basis: reliabilityBasis,
        cancer_summary: cancerSummary?.text,
        cancer_summary_antibody_id: cancerSummary?.antibodyId,
      });
    },
    subcellular: () => ({
      ...given({ summary: record.subcellular?.summary }),
      locations: (record.subcellular?.locations ?? []).map(({ goId, name, role }) => ({
        name,
        role,
        ...given({ go_id: goId }),
      })),
    }),
    antibodies: () =>
      record.antibodies.map((antibody) => describeAntibody(snapshot, gene, antibody)),
    isoforms: () => ({ transcripts: record.transcripts.map((transcript) => ({ ...transcript })) }),
    orthologs: () =>
      record.orthologs.map(({ ensemblId, identityPercent, rank, species }) => ({
        species,
        ensembl_id: ensemblId,
        ...given({ identity_percent: identityPercent, rank }),
      })),
  };
  return Object.fromEntries(sections.map((section) => [section, describe[section]()]));
}

const describeAntibody = (
  snapshot: Snapshot,
  gene: GeneEntry,
  { cellLines, clonality, firstRelease, id, rrid, validation }: AntibodyRecord,
): NonNullable<GeneProfile['antibodies']>[number] => ({
  antibody_id: id,
  ...given({ rrid, clonality, first_release: firstRelease }),
  validation: validation.map((verdict) => ({ ...verdict })),
  cell_lines: cellLines.map(({ locations, name }) => ({ name, locations: [...locations] })),
  also_targets: otherTargets(snapshot, id, gene),
});

/** The best supported pairs come first: those in the most datasets, then by symbol. */
export function describePartners(
  { genes }: Snapshot,
  partners: readonly InteractionPartner[],
): NonNullable<GeneProfile['interactions']> {
  const named = partners.map(({ datasets, ensemblId }) => ({
    ...given({ symbol: genes.get(ensemblId)?.symbol }),
    ensembl_id: ensemblId,
    datasets: [...datasets],
  }));
  const nameOf = ({ ensembl_id, symbol = ensembl_id }: (typeof named)[number]) => symbol;
  return {
    partners: named.sort(
      (a, b) => b.datasets.length - a.datasets.length || (nameOf(a) < nameOf(b) ? -1 : 1),
    ),
    total: named.length,
  };
}
