/**
 * @fileoverview The values of HPA's search fields that filters send, written by
 * hand, and the check that a release still lists them all.
 * @module services/vocabulary/filter-values
 */

import { CANCERS } from './cancer-crosswalk.js';
import { CLASS_GROUPS } from './class-groups.js';
import { CLASS_FIELDS, CLASS_SOURCES, type ClassSource } from './sources.js';
import {
  CLASS_LEVELS,
  type ClassLevel,
  type KeywordType,
  type SearchField,
  type SecretedTo,
} from './types.js';

export const SECRETOME_LABELS: Readonly<Record<SecretedTo, string>> = {
  blood: 'Secreted to blood',
  brain: 'Secreted in brain',
  digestive_system: 'Secreted to digestive system',
  extracellular_matrix: 'Secreted to extracellular matrix',
  female_reproductive_system: 'Secreted in female reproductive system',
  male_reproductive_system: 'Secreted in male reproductive system',
  other_tissues: 'Secreted in other tissues',
  unknown_location: 'Secreted - unknown location',
  intracellular_and_membrane: 'Intracellular and membrane',
  immunoglobulin_genes: 'Immunoglobulin genes',
};

export const KEYWORD_CATEGORIES: Readonly<Record<KeywordType, string>> = {
  disease: 'Disease',
  biological_process: 'Biological process',
  molecular_function: 'Molecular function',
};

export const MAIN_LOCATION = 'Main location';

export const PROGNOSIS = {
  favorable: {
    potential: 'Favorable - potential prognostic',
    validated: 'Favorable - validated prognostic',
  },
  unfavorable: {
    potential: 'Unfavorable - potential prognostic',
    validated: 'Unfavorable - validated prognostic',
  },
} as const;

export const REGULATION = { up: 'Upregulated', down: 'Downregulated' } as const;

/** The categories of a class filter. `any` is every kind of elevated. */
export function classCategories(source: ClassSource, level: ClassLevel): string[] {
  const { categoryPrefix } = CLASS_FIELDS[source];
  const enriched = `${categoryPrefix} enriched`;
  const enhanced = `${categoryPrefix} enhanced`;
  switch (level) {
    case 'any':
      return [enriched, 'Group enriched', enhanced];
    case 'enriched':
      return [enriched];
    case 'group_enriched':
      return ['Group enriched'];
    case 'enhanced':
      return [enhanced];
    case 'highest':
      return ['Is highest expressed'];
  }
}

interface Requirement {
  readonly field: string;
  readonly slot: number;
  readonly values: readonly string[];
}

function requirements(): Requirement[] {
  const tcga = CANCERS.flatMap((cancer) => cancer.tcga.map(({ label }) => label));
  const cptac = CANCERS.flatMap((cancer) => cancer.cptac.map(({ label }) => label));
  return [
    { field: 'sa_location', slot: 0, values: Object.values(SECRETOME_LABELS) },
    { field: 'uniprot_keyword', slot: 0, values: Object.values(KEYWORD_CATEGORIES) },
    { field: 'subcell_location', slot: 1, values: [MAIN_LOCATION] },
    { field: 'prognostic', slot: 0, values: tcga },
    {
      field: 'prognostic',
      slot: 1,
      values: Object.values(PROGNOSIS).flatMap((labels) => Object.values(labels)),
    },
    { field: 'cancer_category_rna', slot: 0, values: tcga },
    { field: 'cancer_de_ms_cptac', slot: 0, values: cptac },
    { field: 'cancer_de_ms_cptac', slot: 1, values: Object.values(REGULATION) },
    ...CLASS_SOURCES.flatMap((source) => {
      const { field, neurons } = CLASS_FIELDS[source];
      const values = CLASS_LEVELS.flatMap((level) => classCategories(source, level));
      const groups = (CLASS_GROUPS[source] ?? []).map(({ group }) => group);
      return [
        { field, slot: 0, values: groups },
        { field, slot: 1, values },
        ...(neurons ? [{ field: neurons.field, slot: 1, values }] : []),
      ];
    }),
  ];
}

/**
 * Checks the values above, the cancer crosswalk, and the class groups against a
 * release. HPA answers a value it doesn't know with an empty list, so one that is
 * gone would read as "no gene matches".
 *
 * @throws {Error} naming what the release no longer lists.
 */
export function checkFilterValues(fields: ReadonlyMap<string, SearchField>): void {
  const missing = requirements().flatMap(({ field, slot, values }) => {
    const listed = new Set(fields.get(field)?.slots[slot]?.values);
    return values.filter((value) => !listed.has(value)).map((value) => `${field}:${value}`);
  });
  if (missing.length > 0) {
    throw new Error(`HPA no longer lists ${[...new Set(missing)].join(', ')}.`);
  }
}
