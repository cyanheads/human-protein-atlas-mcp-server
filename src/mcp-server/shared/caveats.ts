/**
 * @fileoverview What a reader has to know to compare the values in an answer.
 * Each sentence appears only where its condition holds.
 * @module mcp-server/shared/caveats
 */

import type { Source, ValueSource } from '@/services/vocabulary/sources.js';

const INSIDE_BLOCK =
  'Compare names inside this block only. HPA normalizes each source separately, so the same unit in two sources is not the same scale.';
const ONE_DONOR =
  'From one female donor, so there is no testis or prostate. A missing value means not measured, not zero.';
const HIGHER_OF_TWO =
  'Each value is the higher of HPA and GTEx. Name tissue_rna_hpa and tissue_rna_gtex to see whether they agree.';
const STAINING_LEVELS =
  'Levels are read by eye and only ordered: not detected, low, medium, high. A missing level means not assessed.';

const MASS_SPECTROMETRY: ReadonlySet<ValueSource> = new Set([
  'tissue_protein_ms',
  'cell_type_protein_ms',
]);

const isProtein = (source: ValueSource): boolean =>
  MASS_SPECTROMETRY.has(source) || source === 'tissue_protein_ihc';

/** What the values of one block may be compared with. */
export function comparability(source: ValueSource): string {
  if (source === 'tissue_protein_ihc') return STAINING_LEVELS;
  if (MASS_SPECTROMETRY.has(source)) return `${INSIDE_BLOCK} ${ONE_DONOR}`;
  if (source === 'tissue_rna') return `${INSIDE_BLOCK} ${HIGHER_OF_TWO}`;
  return INSIDE_BLOCK;
}

export interface AnswerFacts {
  /** Classes shown, as HPA words them. */
  readonly classes: readonly { class: string; source: Source }[];
  /** A gene in the answer is secreted to blood. */
  readonly secretedToBlood: boolean;
  /** Sources with values in the answer. */
  readonly sources: readonly ValueSource[];
}

/** The caveats whose condition holds, in a fixed order. */
export function caveatsFor({ classes, secretedToBlood, sources }: AnswerFacts): string[] {
  const caveats: string[] = [];
  if (classes.some((entry) => /\benriched$/i.test(entry.class))) {
    caveats.push(
      "Enriched means at least four times any other name in this source's class list. Group enriched means that of a few names together against the rest, so one of them can be close to another. Neither means absent elsewhere.",
    );
  }
  if (new Set(classes.map(({ source }) => source)).size > 1) {
    caveats.push(
      'A class is relative to its own list of names: a gene can be enriched among tissues and unspecific among cell types.',
    );
  }
  if (secretedToBlood && sources.some(isProtein)) {
    caveats.push(
      'A protein secreted to blood can give a signal far from the cells that make it. Check secretome_location for each gene.',
    );
  }
  if (sources.includes('tissue_protein_ihc') && sources.some((source) => !isProtein(source))) {
    caveats.push(
      "HPA's annotators see RNA data when they set the staining profile, so staining does not independently confirm RNA.",
    );
  }
  return caveats;
}
