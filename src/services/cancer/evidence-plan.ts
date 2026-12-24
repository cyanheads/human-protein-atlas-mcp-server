/**
 * @fileoverview Which kinds of cancer evidence cover the cancer a caller named, and
 * under which labels. Each kind comes from a dataset that names cancers its own way.
 * @module services/cancer/evidence-plan
 */

import { listCancers, listTumorTypes, resolveCancer } from '@/services/vocabulary/cancers.js';
import { unknownName } from '@/services/vocabulary/name-resolver.js';
import type { CancerLabels, CptacLabel, Snapshot, TcgaLabel } from '@/services/vocabulary/types.js';

export const EVIDENCE = ['survival', 'tumor_vs_normal', 'staining', 'rna'] as const;
export type Evidence = (typeof EVIDENCE)[number];

export interface EvidencePlan {
  readonly cptac: readonly CptacLabel[];
  /** What to read: the evidence asked for that covers the cancer. */
  readonly evidence: readonly Evidence[];
  readonly notCovered: readonly { cancer: string; evidence: Evidence }[];
  readonly notices: readonly string[];
  /** Cancers of the staining data. */
  readonly staining: readonly string[];
  readonly tcga: readonly TcgaLabel[];
}

/**
 * @param asked Undefined for every kind.
 * @param cancer Undefined for every cancer.
 * @throws {McpError} `unknown_name` for a cancer in none of the datasets.
 */
export function planEvidence(
  snapshot: Snapshot,
  asked: readonly Evidence[] = EVIDENCE,
  cancer?: string,
): EvidencePlan {
  const wanted = EVIDENCE.filter((evidence) => asked.includes(evidence));
  if (cancer === undefined) {
    const all = listCancers();
    return {
      cptac: all.flatMap((entry) => entry.cptac),
      evidence: wanted,
      notCovered: [],
      notices: [],
      staining: all.map(({ plain }) => plain),
      tcga: all.flatMap((entry) => entry.tcga),
    };
  }
  const labels = resolveCancer(snapshot, cancer);
  if (labels.kind === 'miss') throw unknownName('cancer', labels);
  const covering = coverageOf(labels);
  const missing = wanted.filter((evidence) => !covering.includes(evidence));
  return {
    cptac: labels.cptac,
    evidence: wanted.filter((evidence) => covering.includes(evidence)),
    notCovered: missing.map((evidence) => ({ cancer: labels.name, evidence })),
    notices: describeNotCovered(labels.name, missing, covering, wanted),
    staining: labels.staining === undefined ? [] : [labels.staining],
    tcga: labels.tcga,
  };
}

type Coverage = Pick<CancerLabels, 'cptac' | 'staining' | 'tcga'>;

const coverageOf = ({ cptac, staining, tcga }: Coverage): Evidence[] => {
  const covers: Record<Evidence, boolean> = {
    survival: tcga.length > 0,
    tumor_vs_normal: cptac.length > 0,
    staining: staining !== undefined,
    rna: tcga.length > 0,
  };
  return EVIDENCE.filter((evidence) => covers[evidence]);
};

/** What HPA shows and this server can't serve. Without it, a gap would read as HPA's own. */
export const LEFT_OUT_COMPARISON =
  "The cancer page of a gene at HPA also compares tumors with adjacent tissue in ProteinTalks DB data, whose terms don't let this server pass it on.";

const everyOne = new Intl.ListFormat('en', { type: 'conjunction' });

const verb = (subjects: readonly unknown[], one: string, several: string) =>
  subjects.length === 1 ? one : several;

function describeNotCovered(
  name: string,
  missing: readonly Evidence[],
  covering: readonly Evidence[],
  wanted: readonly Evidence[],
): string[] {
  if (missing.length === 0) return [];
  const sentences = [
    `${everyOne.format(missing)} ${verb(missing, 'does', 'do')} not cover ${name}, which ${everyOne.format(covering)} ${verb(covering, 'covers', 'cover')}.`,
  ];
  if (missing.includes('tumor_vs_normal')) sentences.push(LEFT_OUT_COMPARISON);
  const unasked = covering.filter((evidence) => !wanted.includes(evidence));
  if (unasked.length === covering.length) {
    sentences.push(`Repeat the call with evidence ${everyOne.format(unasked)}.`);
  }

  // A dataset's own label is one tumor type of a cancer that another dataset names as a whole.
  const whole = listCancers().find(
    (entry) => entry.plain !== name && listTumorTypes(entry).some((type) => type.name === name),
  );
  if (whole) {
    // A CPTAC label that TCGA has too is a tumor type of its own: colon tumors say nothing of rectal ones.
    const cptac = listTumorTypes(whole).flatMap((type) =>
      type.tcga.length === 0 ? type.cptac : [],
    );
    const held = coverageOf({ cptac, staining: whole.plain, tcga: whole.tcga });
    const under = missing.filter((evidence) => held.includes(evidence));
    if (under.length > 0) {
      sentences.push(
        `HPA files ${everyOne.format(under)} under ${whole.plain}: pass that as cancer to read ${verb(under, 'it', 'them')}.`,
      );
    }
  }
  return sentences;
}
