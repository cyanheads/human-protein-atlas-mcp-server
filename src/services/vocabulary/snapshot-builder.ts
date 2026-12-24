/**
 * @fileoverview Builds a release snapshot from HPA's pages and gene table.
 * @module services/vocabulary/snapshot-builder
 */

import { KEYWORD_CATEGORIES } from './filter-values.js';
import { type GeneTable, readGeneTable } from './gene-table.js';
import { readColumnList, readSearchForm } from './page-readers.js';
import { readRelease } from './release-id.js';
import { assembleSnapshot } from './snapshot.js';
import type {
  BundledFieldSlot,
  MultiplexTissue,
  SearchField,
  SearchFieldSlot,
  Snapshot,
  SnapshotSources,
} from './types.js';

const ANY = 'Any';

/** @throws {Error} when a page lacks what it should hold, or a crosswalk label is gone. */
export function buildSnapshot(sources: SnapshotSources): Snapshot {
  const { homeHtml, dataAccessHtml, geneTable, multiplex, dependentOptions } = sources;
  const release = readRelease(homeHtml);
  const form = readSearchForm(homeHtml);
  const proteinClasses = form.get('protein_class')?.slots[0]?.values ?? [];
  const { genes, keywords } = readGeneTable(geneTable, proteinClasses);
  return assembleSnapshot(
    {
      release,
      multiplex,
      dependentOptionsRelease: dependentOptions?.release ?? multiplex.release,
      columns: readColumnList(dataAccessHtml),
      fields: fillLaterParts(form, keywords, multiplex.tissues, dependentOptions?.slots ?? []),
      keywords,
      genes,
    },
    'refreshed',
  );
}

/**
 * Extracts the bundled dependent slots from an open snapshot so a live refresh
 * can carry them onto a newer release's form (`multiplex_tissue` is rebuilt from
 * `multiplexTissues` instead).
 */
export function extractBundledFieldSlots(
  fields: ReadonlyMap<string, SearchField>,
): BundledFieldSlot[] {
  const extracted: BundledFieldSlot[] = [];
  for (const field of fields.values()) {
    if (field.name === 'multiplex_tissue') continue;
    for (const [slotIndex, slot] of field.slots.entries()) {
      if (!slot.fromBundled) continue;
      extracted.push({
        field: field.name,
        slot: slotIndex,
        ...(slot.values && { values: slot.values }),
        ...(slot.dependent && { dependent: slot.dependent }),
      });
    }
  }
  return extracted;
}

/**
 * Fills the parts the search form loads after a first choice, keying each slot
 * by its parent choice(s) so cross-parent mismatches are rejected.
 */
function fillLaterParts(
  form: ReadonlyMap<string, SearchField>,
  keywords: GeneTable['keywords'],
  multiplex: readonly MultiplexTissue[],
  bundledSlots: readonly BundledFieldSlot[],
): Map<string, SearchField> {
  const fields = new Map(form);

  const keywordField = fields.get('uniprot_keyword');
  if (keywordField && keywordField.slots.length > 1) {
    const byParent = new Map<string, readonly string[]>([
      [KEYWORD_CATEGORIES.biological_process, keywords.biological_process],
      [KEYWORD_CATEGORIES.molecular_function, keywords.molecular_function],
      [KEYWORD_CATEGORIES.disease, keywords.disease],
    ]);
    fields.set(
      'uniprot_keyword',
      replaceSlot(keywordField, 1, (slot) => ({
        label: slot.label,
        multiple: slot.multiple,
        dependent: { parents: [0], byParent },
      })),
    );
  }

  const multiplexField = fields.get('multiplex_tissue');
  if (multiplexField && multiplexField.slots.length >= 3) {
    fields.set('multiplex_tissue', fillMultiplexSlots(multiplexField, multiplex));
  }

  for (const bundled of bundledSlots) {
    const field = fields.get(bundled.field);
    if (!field) continue;
    const existing = field.slots[bundled.slot];
    if (!existing) continue;
    fields.set(
      bundled.field,
      replaceSlot(field, bundled.slot, (slot) => mergeBundledSlot(field, slot, bundled)),
    );
  }

  return fields;
}

function fillMultiplexSlots(
  field: SearchField,
  multiplex: readonly MultiplexTissue[],
): SearchField {
  const allTissues = unique(multiplex.map(({ tissue }) => tissue));
  const allCellTypes = unique(multiplex.flatMap(({ cellTypes }) => cellTypes));

  const tissuesByPanel = new Map<string, readonly string[]>([[ANY, [ANY, ...allTissues]]]);
  const cellsByPanelAndTissue = new Map<string, readonly string[]>([
    [`${ANY};${ANY}`, [ANY, ...allCellTypes]],
  ]);

  const panels = unique([
    ...(field.slots[0]?.values ?? []).filter((value) => value !== ANY),
    ...multiplex.map(({ panel }) => panel),
  ]);
  for (const panel of panels) {
    const rows = multiplex.filter((row) => row.panel === panel);
    tissuesByPanel.set(panel, [ANY, ...unique(rows.map(({ tissue }) => tissue))]);
    cellsByPanelAndTissue.set(`${panel};${ANY}`, [
      ANY,
      ...unique(rows.flatMap(({ cellTypes }) => cellTypes)),
    ]);
  }
  for (const tissue of allTissues) {
    const rows = multiplex.filter((row) => row.tissue === tissue);
    cellsByPanelAndTissue.set(`${ANY};${tissue}`, [
      ANY,
      ...unique(rows.flatMap(({ cellTypes }) => cellTypes)),
    ]);
  }
  for (const { panel, tissue } of multiplex) {
    const key = `${panel};${tissue}`;
    if (cellsByPanelAndTissue.has(key)) continue;
    const rows = multiplex.filter((row) => row.panel === panel && row.tissue === tissue);
    cellsByPanelAndTissue.set(key, [ANY, ...unique(rows.flatMap(({ cellTypes }) => cellTypes))]);
  }

  return {
    name: field.name,
    slots: field.slots.map((slot, index) => {
      if (index === 1) {
        return {
          label: slot.label,
          multiple: slot.multiple,
          dependent: { parents: [0], byParent: tissuesByPanel },
          fromBundled: true,
        };
      }
      if (index === 2) {
        return {
          label: slot.label,
          multiple: slot.multiple,
          dependent: { parents: [0, 1], byParent: cellsByPanelAndTissue },
          fromBundled: true,
        };
      }
      return slot;
    }),
  };
}

/**
 * Merges a bundled slot onto the live form slot. When the live form already lists
 * values for its default first choice (as `conservation_category` and
 * `conservation_overlap` do for `Tissue`), those live values stay authoritative
 * while the bundled non-default branch (`Brain`) rides alongside them.
 */
function mergeBundledSlot(
  field: SearchField,
  slot: SearchFieldSlot,
  bundled: BundledFieldSlot,
): SearchFieldSlot {
  if (bundled.dependent) {
    const byParent = new Map<string, readonly string[]>();
    const [parentIndex] = bundled.dependent.parents;
    const defaultParent =
      bundled.dependent.parents.length === 1 && parentIndex !== undefined
        ? field.slots[parentIndex]?.values?.[0]
        : undefined;
    if (slot.values && slot.values.length > 0 && defaultParent !== undefined) {
      byParent.set(defaultParent, slot.values);
    }
    for (const [parent, values] of bundled.dependent.byParent) {
      if (!byParent.has(parent)) byParent.set(parent, values);
    }
    return {
      label: slot.label,
      multiple: slot.multiple,
      dependent: { parents: bundled.dependent.parents, byParent },
      fromBundled: true,
    };
  }
  if (bundled.values) {
    return {
      label: slot.label,
      multiple: slot.multiple,
      values: bundled.values,
      fromBundled: true,
    };
  }
  return slot;
}

const replaceSlot = (
  field: SearchField,
  index: number,
  update: (slot: SearchFieldSlot) => SearchFieldSlot,
): SearchField => ({
  name: field.name,
  slots: field.slots.map((slot, at) => (at === index ? update(slot) : slot)),
});

const unique = (values: readonly string[]): string[] => [...new Set(values)];
