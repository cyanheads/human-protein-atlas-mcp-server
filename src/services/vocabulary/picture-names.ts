/**
 * @fileoverview A caller's tissue, cancer, or cell line as HPA's pictures name it.
 * Each kind of picture has a list of its own.
 * @module services/vocabulary/picture-names
 */

import type { McpError } from '@cyanheads/mcp-ts-core/errors';
import type { PictureKind } from '@/services/atlas/types.js';
import { listCancers, resolveCancer } from './cancers.js';
import { createNameList, missName, unknownName } from './name-resolver.js';
import { listedNames } from './snapshot-names.js';
import type { NameList, NameMiss, Snapshot } from './types.js';

/** Kinds whose pictures are named after what was stained. A western blot has lanes instead. */
export type NamedKind = Exclude<PictureKind, 'western_blot'>;

const oneOf = new Intl.ListFormat('en', { type: 'disjunction' });

/**
 * The names as HPA spells them, each once. Pictures can spell one with other capitals.
 *
 * @throws {McpError} `unknown_name` for a name HPA doesn't use for this kind.
 */
export function resolvePictureNames(
  snapshot: Snapshot,
  kind: NamedKind,
  asked: readonly string[],
): string[] {
  const lists = LISTS[kind](snapshot);
  const found = new Set<string>();
  const unknown: string[] = [];
  for (const name of asked) {
    const entry = lists.map((list) => list.find(name)?.entry).find((match) => match !== undefined);
    if (entry) found.add(entry.value);
    else unknown.push(name);
  }
  const [first, ...others] = unknown;
  if (first !== undefined) throw unknownPictureName(snapshot, kind, lists[0], first, others);
  return [...found];
}

type Lists = readonly [main: NameList, ...others: NameList[]];

const STAINED_CANCERS = createNameList(
  'cancers',
  listCancers().map(({ plain, aliases }) => ({ value: plain, ...(aliases && { aliases }) })),
  `${listCancers().length} cancers HPA stained`,
);

const LISTS: Readonly<Record<NamedKind, (snapshot: Snapshot) => Lists>> = {
  tissue: ({ names }) => [names.values.tissue_protein_ihc],
  cancer: () => [STAINED_CANCERS],
  // A line HPA only measured RNA in is known too: it has no picture.
  cell: (snapshot) => [picturedCellLines(snapshot), snapshot.names.values.cell_line_rna],
  multiplex: ({ names }) => [names.multiplexTissues],
};

/** The lines HPA looked at under the microscope, sperm among them. */
function picturedCellLines({ fields }: Snapshot): NameList {
  const lines = listedNames(fields, 'subcell_location_celline', 1).map((value) => ({
    value,
    // `BJ [Human fibroblast]` is BJ.
    aliases: [value.replace(/ \[.*\]$/, '')],
  }));
  return createNameList('cell_lines', lines, `${lines.length} cell lines HPA has pictures of`);
}

function unknownPictureName(
  snapshot: Snapshot,
  kind: NamedKind,
  names: NameList,
  name: string,
  others: readonly string[],
): McpError {
  const miss = (kind === 'cancer' && datasetLabel(snapshot, name)) || missName(names, name);
  const also =
    others.length > 0
      ? `Nor is ${oneOf.format(others.map((other) => `"${other}"`))} a name of this kind.`
      : undefined;
  return unknownName('names', miss, also);
}

/** A label of the TCGA or CPTAC data can be narrower than the cancer HPA stained, so it isn't read as that. */
function datasetLabel(snapshot: Snapshot, name: string): NameMiss | undefined {
  const cancer = resolveCancer(snapshot, name);
  if (cancer.kind === 'miss') return;
  const labels = new Set([...cancer.tcga, ...cancer.cptac].map(({ label }) => label));
  const stained = listCancers()
    .filter(({ tcga, cptac }) => [...tcga, ...cptac].some(({ label }) => labels.has(label)))
    .map(({ plain }) => plain);
  return {
    kind: 'miss',
    value: name,
    topic: 'cancers',
    nearest: stained,
    ...(STAINED_CANCERS.holds !== undefined && { holds: STAINED_CANCERS.holds }),
    note: `HPA's tumor pictures are under ${oneOf.format(stained)}, with the diagnosis of each patient beside them.`,
  };
}
