/**
 * @fileoverview Resolves a caller's `cancer` input against HPA's 30 cell-line groups
 * and finds the group's single `cell_RNA_<group>` column specifier.
 * @module services/cell-lines/group-resolver
 */

import { withAliases } from '@/services/vocabulary/name-aliases.js';
import { createNameList, resolveName, unknownName } from '@/services/vocabulary/name-resolver.js';
import type { ColumnId, NameList, Snapshot, ValueColumn } from '@/services/vocabulary/types.js';

export interface CellLineGroup {
  /** Single `cell_RNA_<group>` search specifier covering every line in the group. */
  readonly column: ColumnId;
  /** Value columns of every cell line in this group, in snapshot order. */
  readonly columns: readonly ValueColumn[];
  /** Canonical HPA group name as in the snapshot (e.g. `Head and neck cancer`). */
  readonly name: string;
}

interface GroupIndex {
  readonly byName: ReadonlyMap<string, CellLineGroup>;
  readonly names: NameList;
}

const groupIndexCache = new WeakMap<Snapshot, GroupIndex>();

function indexOf(snapshot: Snapshot): GroupIndex {
  const cached = groupIndexCache.get(snapshot);
  if (cached) return cached;

  const grouped = new Map<string, { column: ColumnId; columns: ValueColumn[] }>();
  for (const vc of snapshot.valueColumns.cell_line_rna) {
    if (vc.group === undefined) continue;
    let bucket = grouped.get(vc.group);
    if (!bucket) {
      bucket = { column: vc.column, columns: [] };
      grouped.set(vc.group, bucket);
    }
    bucket.columns.push(vc);
  }

  const byName = new Map<string, CellLineGroup>();
  for (const [name, { column, columns }] of grouped) {
    byName.set(name, { name, column, columns });
  }
  const names = createNameList(
    'cell_lines',
    withAliases(byName.keys()),
    `${byName.size.toLocaleString('en-US')} cell line groups`,
  );
  const built: GroupIndex = { byName, names };
  groupIndexCache.set(snapshot, built);
  return built;
}

/**
 * Matches a caller's `cancer` input to one of HPA's 30 cell-line groups.
 *
 * @throws {McpError} `unknown_name` (`topic: 'cell_lines'`) with nearest group names.
 */
export function resolveCellLineGroup(snapshot: Snapshot, value: string): CellLineGroup {
  const { byName, names } = indexOf(snapshot);
  const match = resolveName(names, value);
  if (match.kind === 'hit') {
    const group = byName.get(match.entry.value);
    if (!group) throw new Error(`No cell-line group for ${match.entry.value}.`);
    return group;
  }

  // If the caller passed an individual cell line name, point them to its cancer group.
  const singleLine = snapshot.names.values.cell_line_rna.find(value);
  const lineGroup =
    singleLine &&
    snapshot.valueColumns.cell_line_rna.find((vc) => vc.name === singleLine.entry.value)?.group;
  const elsewhere =
    singleLine && lineGroup
      ? `"${singleLine.entry.value}" is a single cell line in ${lineGroup}. Pass "${lineGroup}" for its group, or use hpa_get_expression for one line.`
      : undefined;

  throw unknownName('cancer', match, elsewhere);
}
