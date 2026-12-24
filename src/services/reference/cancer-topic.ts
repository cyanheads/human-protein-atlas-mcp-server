/**
 * @fileoverview Every cancer name other tools accept: HPA's plain names, each
 * followed by the labels its other datasets use for it.
 * @module services/reference/cancer-topic
 */

import {
  type CancerCrosswalkEntry,
  LABEL_ALIASES,
} from '@/services/vocabulary/cancer-crosswalk.js';
import {
  CANCER_NAMES,
  type LabelGroup,
  listCancers,
  listTumorTypes,
} from '@/services/vocabulary/cancers.js';
import type { ReferenceEntry, TopicContent } from './reference-entry.js';

export const readCancers = (): TopicContent => ({
  entries: listCancers().flatMap((cancer) => [
    {
      value: cancer.plain,
      ...(cancer.aliases && { aliases: cancer.aliases }),
      sources: ['staining', ...evidenceFor(cancer)],
    },
    ...listTumorTypes(cancer).map((type) => describeType(cancer.plain, type)),
  ]),
  lists: [CANCER_NAMES],
});

/** The parts of `hpa_get_cancer_evidence` that rest on TCGA and CPTAC. */
const evidenceFor = ({ cptac, tcga }: Pick<CancerCrosswalkEntry, 'cptac' | 'tcga'>): string[] => [
  ...(tcga.length > 0 ? ['survival', 'rna'] : []),
  ...(cptac.length > 0 ? ['tumor_vs_normal'] : []),
];

function describeType(plain: string, type: LabelGroup): ReferenceEntry {
  const { cptac, name, tcga } = type;
  const datasets = [...(tcga.length > 0 ? ['TCGA'] : []), ...(cptac.length > 0 ? ['CPTAC'] : [])];
  const cohort = tcga.some(({ validated }) => validated)
    ? ' Survival was tested in a second cohort too.'
    : '';
  const aliases = LABEL_ALIASES.find(([label]) => label === name)?.[1];
  return {
    value: name,
    group: plain,
    description: `${datasets.join(' and ')} label.${cohort}`,
    ...(aliases && { aliases }),
    sources: evidenceFor(type),
  };
}
