/**
 * @fileoverview Turns the cancer evidence of one gene into its part of the answer.
 * @module mcp-server/tools/cancer/evidence-rows
 */

import type { GeneClass } from '@/mcp-server/shared/gene-classes.js';
import type { PartFailure } from '@/mcp-server/shared/settle-parts.js';
import { given } from '@/services/atlas/record-xml.js';
import type { AntibodyRecord, CancerStaining } from '@/services/atlas/types.js';
import { type Evidence, LEFT_OUT_COMPARISON } from '@/services/cancer/evidence-plan.js';
import type { Survival, TumorChanges, TumorStaining } from '@/services/cancer/gene-evidence.js';
import { SOURCES } from '@/services/vocabulary/sources.js';
import type { GeneEntry } from '@/services/vocabulary/types.js';
import type { EvidenceOutput, GeneEvidence } from './evidence-output.js';
import type { EvidenceByGene } from './read-evidence.js';

type Described = Pick<GeneEvidence, Evidence>;

/** How each kind of evidence came about, which decides what it can be used for. */
const METHODS: Readonly<Record<Evidence, string>> = {
  survival:
    'HPA splits patients at the RNA level that gives the lowest log-rank p between the 20th and 80th percentiles and calls p below 0.001 prognostic, which overstates significance. Validated means the same direction in TCGA and an independent cohort, which exists for 10 of 21 cancers. An association is not a cause or a treatment guide.',
  tumor_vs_normal: `CPTAC mass spectrometry, tumor against normal tissue. HPA publishes the fold change and adjusted p, not the sample counts. Not comparable with plasma fold changes. ${LEFT_OUT_COMPARISON}`,
  staining:
    "Patients per staining level, up to 12 per cancer, read by eye. Small numbers: report counts, not percentages. HPA publishes one antibody's counts for a gene, and its other antibodies can give very different ones, so name the antibody. To see these tumors, pass it as antibody to hpa_get_images, which can default to another.",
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

const describeStaining = ({
  antibody,
  others,
  results,
}: TumorStaining): GeneEvidence['staining'] => ({
  assessed: results.length > 0,
  ...(antibody && describeAntibody(antibody)),
  results: results.map(describePatients),
  ...(others && {
    other_antibodies: others.map((other) => ({
      ...describeAntibody(other.antibody),
      results: other.results.map(describePatients),
    })),
  }),
});

const everyOne = new Intl.ListFormat('en', { type: 'conjunction' });

/**
 * For staining that stands without the name of its antibody.
 *
 * @param failed By Ensembl ID.
 * @param genes The genes in the answer.
 */
export function describeWithoutAntibodies(
  failed: readonly PartFailure<string>[],
  genes: readonly GeneEntry[],
): string[] {
  const missing = genes.flatMap(({ ensemblId, symbol }) => {
    const failure = failed.find(({ part }) => part === ensemblId);
    return failure ? [{ symbol, isFinal: failure.reason === 'upstream_changed' }] : [];
  });
  if (missing.length === 0) return [];
  const symbols = everyOne.format(missing.map(({ symbol }) => symbol));
  const advice = missing.every(({ isFinal }) => isFinal)
    ? ''
    : ' Repeat the call in a minute to get it.';
  return [
    `The antibody behind the tumor staining of ${symbols} could not be read. Other antibodies of a gene can give very different counts.${advice}`,
  ];
}

const describeAntibody = ({ id, validation }: AntibodyRecord) => ({
  antibody_id: id,
  ...given({ reliability: validation.find(({ assay }) => assay === 'staining')?.verdict }),
});

const describePatients = ({ cancer, high, low, medium, notDetected }: CancerStaining) => ({
  cancer,
  high,
  medium,
  low,
  not_detected: notDetected,
  patients: high + medium + low + notDetected,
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
