/**
 * @fileoverview Builds a release snapshot from HPA's pages and gene table.
 * @module services/vocabulary/snapshot-builder
 */

import { type GeneTable, readGeneTable } from './gene-table.js';
import { readColumnList, readSearchForm } from './page-readers.js';
import { readRelease } from './release-id.js';
import { assembleSnapshot } from './snapshot.js';
import type { MultiplexTissue, SearchField, Snapshot, SnapshotSources } from './types.js';

/** @throws {Error} when a page lacks what it should hold, or a crosswalk label is gone. */
export function buildSnapshot(sources: SnapshotSources): Snapshot {
  const { homeHtml, dataAccessHtml, geneTable, multiplex } = sources;
  const release = readRelease(homeHtml);
  const form = readSearchForm(homeHtml);
  const proteinClasses = form.get('protein_class')?.slots[0]?.values ?? [];
  const { genes, keywords } = readGeneTable(geneTable, proteinClasses);
  return assembleSnapshot(
    {
      release,
      multiplex,
      columns: readColumnList(dataAccessHtml),
      fields: fillLaterParts(form, keywords, multiplex.tissues),
      keywords,
      genes,
    },
    'refreshed',
  );
}

/**
 * Adds the values of the parts that the form loads after a first choice, where the
 * gene table or the multiplex names have them. The list holds what any first choice
 * leads to.
 */
function fillLaterParts(
  form: ReadonlyMap<string, SearchField>,
  keywords: GeneTable['keywords'],
  multiplex: readonly MultiplexTissue[],
): Map<string, SearchField> {
  const later: Readonly<Record<string, readonly (readonly string[])[]>> = {
    uniprot_keyword: [Object.values(keywords).flat()],
    multiplex_tissue: [
      ['Any', ...multiplex.map(({ tissue }) => tissue)],
      ['Any', ...multiplex.flatMap(({ cellTypes }) => cellTypes)],
    ],
  };
  const fields = new Map(form);
  for (const [name, lists] of Object.entries(later)) {
    const field = form.get(name);
    if (!field) continue;
    const slots = field.slots.map((slot, index) => {
      const values = index > 0 ? lists[index - 1] : undefined;
      return values ? { ...slot, values: [...new Set(values)] } : slot;
    });
    fields.set(name, { name, slots });
  }
  return fields;
}
