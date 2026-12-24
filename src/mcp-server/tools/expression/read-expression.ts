/**
 * @fileoverview Reads what the sources hold for a list of genes. Live sources share
 * requests, each data file is its own, and a source that can't be read doesn't stop
 * the others.
 * @module mcp-server/tools/expression/read-expression
 */

import { classColumns, type GeneClass, readClass } from '@/mcp-server/shared/gene-classes.js';
import { readSecretome, SECRETOME_COLUMN } from '@/mcp-server/shared/secretome.js';
import { type PartFailure, settleParts } from '@/mcp-server/shared/settle-parts.js';
import { numberOf, textOf } from '@/services/atlas/column-values.js';
import { fitsOneRequest, readGenes } from '@/services/atlas/search-api.js';
import type { SearchRow } from '@/services/atlas/types.js';
import { type NamedValue, rankValues } from '@/services/expression/ranking.js';
import { readStaining, type StainingEntry } from '@/services/expression/staining.js';
import { useFile } from '@/services/index/index-store.js';
import {
  FILE_SOURCES,
  type FileSource,
  type LiveSource,
  STAINING_RELIABILITY_COLUMN,
  type ValueSource,
} from '@/services/vocabulary/sources.js';
import type { ColumnId, RequestScope, Snapshot } from '@/services/vocabulary/types.js';

/** What one source holds for one gene. Staining has entries, every other source values. */
export type GeneReading =
  | {
      /** The three data files have no classes. */
      readonly classification?: GeneClass;
      readonly kind: 'values';
      /** Measured names only, highest first. */
      readonly values: readonly NamedValue[];
    }
  | {
      /** Assessed entries only, strongest first. */
      readonly entries: readonly StainingEntry[];
      readonly kind: 'staining';
      /** HPA's score for the antibodies behind the entries. */
      readonly reliability?: string;
    };

export interface SourceReading {
  /** By Ensembl ID. */
  readonly genes: ReadonlyMap<string, GeneReading>;
  /** Names the source has a place for, measured or not. */
  readonly namesTotal: number;
  readonly source: ValueSource;
}

export interface ExpressionReading {
  /** Genes of the snapshot that HPA's search no longer returns. */
  readonly dropped: ReadonlySet<string>;
  readonly failed: readonly PartFailure<ValueSource>[];
  /** By Ensembl ID, for genes HPA gives one. Empty when only data files were read. */
  readonly secretomeLocations: ReadonlyMap<string, string>;
  /** Sources that could be read, in the order asked. */
  readonly sources: readonly SourceReading[];
}

const DATA_FILE = {
  tissue_rna_hpa: 'rna_tissue_hpa',
  tissue_rna_gtex: 'rna_tissue_gtex',
  tissue_rna_fantom: 'rna_tissue_fantom',
} as const satisfies Record<FileSource, string>;

export const isFileSource = (source: ValueSource): source is FileSource =>
  FILE_SOURCES.some((file) => file === source);

/** Sources read by one request, or one data file. */
type Part = { readonly file: FileSource } | { readonly live: readonly LiveSource[] };

interface PartReading {
  readonly rows?: ReadonlyMap<string, SearchRow>;
  readonly sources: readonly SourceReading[];
}

/** @throws {McpError} the first failure when no source could be read. */
export async function readExpression(
  scope: RequestScope,
  ensemblIds: readonly string[],
  sources: readonly ValueSource[],
): Promise<ExpressionReading> {
  if (ensemblIds.length === 0) {
    return { sources: [], failed: [], dropped: new Set(), secretomeLocations: new Map() };
  }
  const live = sources.filter((source): source is LiveSource => !isFileSource(source));
  const parts: Part[] = [
    ...shareRequests(scope.snapshot, ensemblIds, live).map((group) => ({ live: group })),
    ...sources.filter(isFileSource).map((file) => ({ file })),
  ];
  const { done, failed } = await settleParts(scope, parts, (part) =>
    'file' in part
      ? readDataFile(scope, ensemblIds, part.file)
      : readLive(scope, ensemblIds, part.live),
  );

  const readings = [...done.values()];
  const answers = readings.flatMap(({ rows }) => rows ?? []);
  const inOrder = (one: ValueSource, other: ValueSource) =>
    sources.indexOf(one) - sources.indexOf(other);
  return {
    sources: readings
      .flatMap((reading) => reading.sources)
      .sort((one, other) => inOrder(one.source, other.source)),
    failed: failed
      .flatMap(({ part, ...failure }) =>
        ('file' in part ? [part.file] : part.live).map((source) => ({ ...failure, part: source })),
      )
      .sort((one, other) => inOrder(one.part, other.part)),
    dropped: new Set(ensemblIds.filter((id) => answers.some((rows) => !rows.has(id)))),
    secretomeLocations: readSecretomeLocations(scope.snapshot, answers),
  };
}

function readSecretomeLocations(
  snapshot: Snapshot,
  answers: readonly ReadonlyMap<string, SearchRow>[],
): ReadonlyMap<string, string> {
  const locations = new Map<string, string>();
  for (const [id, row] of answers.flatMap((rows) => [...rows])) {
    const { location } = readSecretome(snapshot, row);
    if (location !== undefined) locations.set(id, location);
  }
  return locations;
}

// ── Live sources ────────────────────────────────────────────────────────

/** One column can stand for many values: a cancer's cell lines, a tissue's cell types. */
const columnsOfAll = (
  { valueColumns }: Snapshot,
  sources: readonly LiveSource[],
): readonly ColumnId[] => [
  ...new Set([
    SECRETOME_COLUMN,
    ...sources.flatMap((source) => [
      ...(source === 'tissue_protein_ihc' ? [STAINING_RELIABILITY_COLUMN] : classColumns(source)),
      ...valueColumns[source].map(({ column }) => column),
    ]),
  ]),
];

/**
 * Puts as many sources in one request as its address has room for. A source is not
 * split over two, so a request that fails costs only the sources it was for.
 */
function shareRequests(
  snapshot: Snapshot,
  ensemblIds: readonly string[],
  sources: readonly LiveSource[],
): LiveSource[][] {
  const groups: LiveSource[][] = [];
  for (const source of sources) {
    const last = groups.at(-1);
    const shared = last && columnsOfAll(snapshot, [...last, source]);
    if (last && shared && fitsOneRequest(ensemblIds, shared)) last.push(source);
    else groups.push([source]);
  }
  return groups;
}

async function readLive(
  scope: RequestScope,
  ensemblIds: readonly string[],
  sources: readonly LiveSource[],
): Promise<PartReading> {
  const { snapshot } = scope;
  const rows = await readGenes(scope, ensemblIds, columnsOfAll(snapshot, sources));
  return {
    rows,
    sources: sources.map((source) => ({
      source,
      namesTotal: snapshot.valueColumns[source].length,
      genes: new Map(Array.from(rows, ([id, row]) => [id, readRow(snapshot, source, row)])),
    })),
  };
}

function readRow({ valueColumns }: Snapshot, source: LiveSource, row: SearchRow): GeneReading {
  if (source === 'tissue_protein_ihc') {
    const reliability = textOf(row.get(STAINING_RELIABILITY_COLUMN));
    return {
      kind: 'staining',
      entries: readStaining(row, valueColumns[source]),
      ...(reliability !== undefined && { reliability }),
    };
  }
  const values = valueColumns[source].flatMap(({ header, name, group }) => {
    const value = numberOf(row.read(header));
    return value === undefined ? [] : { name, value, ...(group !== undefined && { group }) };
  });
  return { kind: 'values', values: rankValues(values), classification: readClass(row, source) };
}

// ── Data files ──────────────────────────────────────────────────────────

async function readDataFile(
  scope: RequestScope,
  ensemblIds: readonly string[],
  source: FileSource,
): Promise<PartReading> {
  const file = await useFile(scope, DATA_FILE[source]);
  const genes = ensemblIds.map((id): [string, GeneReading] => {
    // A gene the file lacks has no value under any name.
    const values = Array.from(file.values(id) ?? [], ([name, value]) => ({ name, value }));
    return [id, { kind: 'values', values: rankValues(values) }];
  });
  return { sources: [{ source, namesTotal: file.tissues.length, genes: new Map(genes) }] };
}
