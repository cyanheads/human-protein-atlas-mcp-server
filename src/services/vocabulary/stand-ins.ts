/**
 * @fileoverview What to ask a source for when it lacks a name but holds the same
 * thing under another, written by hand.
 * @module services/vocabulary/stand-ins
 */

import { CLASS_GROUPS } from './class-groups.js';
import type { Source, ValueSource } from './sources.js';
import type { NameList, Snapshot } from './types.js';

/**
 * By tissue. Only tissues that are mostly one cell type have one: in the pancreas or
 * the kidney a single type would answer another question.
 */
const SAME_ELSEWHERE: ReadonlyMap<string, readonly string[]> = new Map([
  ['adipose tissue', ['Adipocytes']],
  ['choroid plexus', ['Choroid plexus epithelial cells']],
  ['heart muscle', ['Cardiomyocytes']],
  // Staining keeps the shorter name.
  ['hippocampal formation', ['hippocampus']],
  ['liver', ['Hepatocytes']],
  ['skeletal muscle', ['Myonuclei', 'Skeletal myofibers']],
  ['smooth muscle', ['Smooth muscle cells']],
  ['thymus', ['Thymocytes']],
]);

/** Sources whose names are tissues or brain regions, the fullest list first. */
const TISSUE_SOURCES = [
  'tissue_rna',
  'tissue_protein_ihc',
  'tissue_protein_ms',
  'brain_region_rna',
] as const satisfies readonly ValueSource[];

/** The name to pass for a tissue in a source that lacks it, as the source spells it. */
export function findStandIn(
  { names }: Snapshot,
  source: ValueSource,
  name: string,
): string | undefined {
  const values: Readonly<Record<ValueSource, NameList>> = names.values;
  for (const holder of TISSUE_SOURCES) {
    const tissue = values[holder].find(name)?.entry.value;
    if (tissue === undefined) continue;
    const others =
      source === 'tissue_rna_gtex'
        ? // GTEx publishes one value for each group of tissues.
          [holder === 'brain_region_rna' ? 'brain' : groupOf(holder, tissue)]
        : (SAME_ELSEWHERE.get(tissue) ?? []);
    for (const other of others) {
      const found = other === undefined ? undefined : values[source].find(other);
      if (found) return found.entry.value;
    }
  }
  return;
}

const groupOf = (source: Source, tissue: string): string | undefined =>
  CLASS_GROUPS[source]?.find(({ members }) => members.includes(tissue))?.group;
