/**
 * @fileoverview Turns the cancer evidence of one gene into its part of the answer.
 * @module mcp-server/tools/cancer/evidence-rows
 */

import type { GeneClass } from '@/mcp-server/shared/gene-classes.js';
import { given } from '@/services/atlas/record-xml.js';
import type { Evidence } from '@/services/cancer/evidence-plan.js';
import type { Survival, TumorChanges } from '@/services/cancer/gene-evidence.js';
import type { CancerStaining } from '@/services/index/types.js';
import { SOURCES } from '@/services/vocabulary/sources.js';
import type { EvidenceOutput, GeneEvidence } from './evidence-output.js';
import type { EvidenceByGene } from './read-evidence.js';

type Described = Pick<GeneEvidence, Evidence>;

/** How each kind of evidence came about, which decides what it can be used for. */
const METHODS: Readonly<Record<Evidence, string>> = {
  survival:
    'HPA splits patients at the RNA level that gives the lowest log-rank p between the 20th and 80th percentiles and calls p below 0.001 prognostic, which overstates significance. Validated means the same direction in TCGA and an independent cohort, which exists for 10 of 21 cancers. An association is not a cause or a treatment guide.',
  tumor_vs_normal:
    'CPTAC mass spectrometry, tumor against normal tissue. HPA publishes the fold change and adjusted p, not the sample counts. Not comparable with plasma fold changes.',
  staining:
    'Patients per staining level, up to 12 per cancer, read by eye. Small numbers: report counts, not percentages.',
  rna: 'Specificity among 21 cancers in TCGA. HPA publishes values only for the cancers where the gene is elevated.',
};

export const describeMethods = (read: readonly Evidence[]): EvidenceOutput['methods'] =>
  Object.fromEntries(read.map((evidence) => [evidence, METHODS[evidence]]));

export function describeEvidence(evidence: EvidenceByGene, ensemblId: string): Described {
  const survival = evidence.survival?.get(ensemblId);
  const changes = evidence.tumor_vs_normal?.get(ensemblId);
  const staining = evidence.staining?.get(ensemblId);
  const rna = evidence.rna?.get(ensemblId);
  return given({
    survival: survival && describeSurvival(survival),
    tumor_vs_normal: changes && describeChanges(changes),
    staining: staining && describeStaining(staining),
    rna: rna && describeRna(rna),
  });
}

const describeSurvival = ({ notTested, results }: Survival): GeneEvidence['survival'] => ({
  results: results.map((result) => ({
    cancer: result.cancer,
    cohort: result.cohort,
    verdict: result.verdict,
    ...given({ direction: result.direction, strength: result.strength }),
    log_rank_p: result.logRankP,
    log_rank_p_text: result.logRankPText,
  })),
  not_tested: notTested.map(({ cancer, cohort }) => ({ cancer, cohort })),
});

const describeChanges = ({
  notMeasured,
  results,
}: TumorChanges): GeneEvidence['tumor_vs_normal'] => ({
  results: results.map((change) => ({
    cancer: change.cancer,
    log2_fold_change: change.log2FoldChange,
    adjusted_p: change.adjustedP,
    adjusted_p_text: change.adjustedPText,
  })),
  not_measured: [...notMeasured],
});

const describeStaining = (results: readonly CancerStaining[]): GeneEvidence['staining'] => ({
  assessed: results.length > 0,
  results: results.map(({ cancer, high, low, medium, notDetected }) => ({
    cancer,
    high,
    medium,
    low,
    not_detected: notDetected,
    patients: high + medium + low + notDetected,
  })),
});

const describeRna = ({ elevatedIn, ...rna }: GeneClass): GeneEvidence['rna'] => ({
  ...given({ class: rna.class, distribution: rna.distribution, score: rna.score }),
  elevated: elevatedIn
    .toSorted((one, other) => (other.value ?? 0) - (one.value ?? 0))
    .map(({ name, value }) => ({
      cancer: name,
      ...given({ value }),
      unit: SOURCES.cancer_rna.unit,
    })),
});
