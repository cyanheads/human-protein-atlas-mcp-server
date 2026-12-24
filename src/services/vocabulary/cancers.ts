/**
 * @fileoverview One cancer name across the four datasets that name cancers differently.
 * @module services/vocabulary/cancers
 */

import { CANCERS, type CancerCrosswalkEntry, LABEL_ALIASES } from './cancer-crosswalk.js';
import { couldMean } from './could-mean.js';
import { fold } from './fold.js';
import { createNameList, missName } from './name-resolver.js';
import type { CancerLabels, CptacLabel, NameMiss, Snapshot, TcgaLabel } from './types.js';

export type { CancerCrosswalkEntry } from './cancer-crosswalk.js';

/** Every cancer of the staining data with its labels elsewhere, in HPA's order. */
export function listCancers(): readonly CancerCrosswalkEntry[] {
  return CANCERS;
}

/** The labels that mean one tumor type. TCGA and CPTAC often differ in letter case alone. */
export interface LabelGroup {
  readonly cptac: CptacLabel[];
  readonly name: string;
  readonly tcga: TcgaLabel[];
}

const labelGroups = new Map<string, LabelGroup>();
const groupFor = (label: string): LabelGroup => {
  const key = fold(label);
  const group = labelGroups.get(key) ?? { name: label, tcga: [], cptac: [] };
  labelGroups.set(key, group);
  return group;
};
for (const { tcga, cptac } of CANCERS) {
  for (const label of tcga) groupFor(label.label).tcga.push(label);
  for (const label of cptac) groupFor(label.label).cptac.push(label);
}

/** The tumor types one cancer of the crosswalk covers. */
export const listTumorTypes = ({ cptac, tcga }: CancerCrosswalkEntry): readonly LabelGroup[] => [
  ...new Set([...tcga, ...cptac].map(({ label }) => groupFor(label))),
];

const LABEL_NAMES = createNameList(
  'cancers',
  Array.from(labelGroups.values(), ({ name, cptac }) => ({
    value: name,
    aliases: [
      ...cptac.map((label) => label.file),
      ...LABEL_ALIASES.flatMap(([label, aliases]) => (fold(label) === fold(name) ? aliases : [])),
    ],
  })),
);
const PLAIN_NAMES = createNameList(
  'cancers',
  CANCERS.map(({ plain, aliases }) => ({ value: plain, ...(aliases && { aliases }) })),
);
/** Every name `resolveCancer` takes. */
export const CANCER_NAMES = createNameList(
  'cancers',
  [...PLAIN_NAMES.entries, ...LABEL_NAMES.entries],
  `${CANCERS.length} cancers HPA holds, nor a dataset's own label for one`,
);

/**
 * A plain name selects all its labels; a dataset's own label selects that one alone.
 *
 * @param _snapshot The crosswalk is the same for every snapshot: one that lacks a
 *   label of it isn't built.
 */
export function resolveCancer(_snapshot: Snapshot, value: string): CancerLabels | NameMiss {
  const plain = PLAIN_NAMES.find(value)?.entry.value;
  const entry = CANCERS.find((cancer) => cancer.plain === plain);
  if (entry) {
    return {
      kind: 'hit',
      name: entry.plain,
      staining: entry.plain,
      tcga: entry.tcga,
      cptac: entry.cptac,
    };
  }
  const label = LABEL_NAMES.find(value)?.entry.value;
  const group = label === undefined ? undefined : labelGroups.get(fold(label));
  return group ? { kind: 'hit', ...group } : missCancer(value);
}

function missCancer(value: string): NameMiss {
  const miss = missName(CANCER_NAMES, value);
  if (miss.note !== undefined) return miss;
  return { ...miss, nearest: miss.nearest.filter((name) => couldMean(value, name)) };
}

/** Column of a survival result, as the search API takes it. */
export const survivalColumn = (label: string, cohort: 'TCGA' | 'validation'): string =>
  `prognostic_${label.replaceAll(' ', '_')}_(${cohort})`;
