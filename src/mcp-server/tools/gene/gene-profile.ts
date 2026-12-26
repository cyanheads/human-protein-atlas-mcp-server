/**
 * @fileoverview What the profile says of a gene: the columns to ask for, and the
 * fields made from a search row.
 * @module mcp-server/tools/gene/gene-profile
 */

import { genePageUrl } from '@/mcp-server/shared/credits.js';
import { classColumns, readClass } from '@/mcp-server/shared/gene-classes.js';
import { geneIdentity } from '@/mcp-server/shared/schemas.js';
import { readSecretome, SECRETOME_COLUMN } from '@/mcp-server/shared/secretome.js';
import { listOf, numberOf, textOf } from '@/services/atlas/column-values.js';
import type { SearchRow } from '@/services/atlas/types.js';
import type { ClassList } from '@/services/gene-search/class-filters.js';
import {
  CLASS_FIELDS,
  CLASS_SOURCES,
  SOURCES,
  STAINING_RELIABILITY_COLUMN,
} from '@/services/vocabulary/sources.js';
import type {
  ColumnId,
  RequestScope,
  ResolvedGene,
  Snapshot,
} from '@/services/vocabulary/types.js';
import { given } from '@/utils/given.js';
import { CLUSTER_RESOURCES, type ClusterResource, type GeneProfile } from './gene-output.js';

const COLUMN = {
  chromosome: 'chr',
  proteinClasses: 'pc',
  processes: 'upbp',
  functions: 'up_mf',
  diseases: 'di',
  evidence: 'pe',
  immunoassay: 'blconcia',
  massSpec: 'blconcms',
  mainLocations: 'scml',
  additionalLocations: 'scal',
  locationReliability: 'relce',
  partners: 'interactions',
} as const satisfies Record<string, ColumnId>;

const CLUSTER_COLUMN: Readonly<Record<ClusterResource, ColumnId>> = {
  tissue: 'ectissue',
  brain: 'ecbrain',
  single_cell: 'ecsinglecell',
  blood: 'ecblood',
  cell_line: 'eccellline',
};

const CLUSTER_FIELD: Readonly<Record<ClusterResource, string>> = {
  tissue: 'expressionclustertissue',
  brain: 'expressionclusterbrain',
  single_cell: 'expressionclustersinglecell',
  blood: 'expressionclusterblood',
  cell_line: 'expressionclustercellline',
};

const CLUSTER_TEXT = /^Cluster (\d+): (.+)$/;

/** A source with classes among neurons alone has two lists. */
const CLASS_LISTS: readonly ClassList[] = CLASS_SOURCES.flatMap((source) => [
  { source, amongNeurons: false },
  ...(CLASS_FIELDS[source].neurons ? [{ source, amongNeurons: true }] : []),
]);

/** Symbol, synonyms, accessions, description, and antibodies come from the snapshot. */
export const PROFILE_COLUMNS: readonly ColumnId[] = [
  ...Object.values(COLUMN),
  SECRETOME_COLUMN,
  STAINING_RELIABILITY_COLUMN,
  ...Object.values(CLUSTER_COLUMN),
  ...CLASS_LISTS.flatMap(({ amongNeurons, source }) => classColumns(source, amongNeurons)),
];

/** What makes up more than a picogram per liter, largest first. */
const CONCENTRATION_UNITS = [
  { unit: 'g/L', size: 1e12 },
  { unit: 'mg/L', size: 1e9 },
  { unit: 'µg/L', size: 1e6 },
  { unit: 'ng/L', size: 1e3 },
] as const;

/** 42500000000000 pg/L as 42.5 g/L, which is hard to misread by a power of ten. */
function readableAmount(pgPerL: number): string {
  const { unit, size } = CONCENTRATION_UNITS.find((entry) => pgPerL >= entry.size) ?? {
    unit: 'pg/L',
    size: 1,
  };
  // Leaves out the digits that dividing adds, and none that HPA publishes.
  return `${Number((pgPerL / size).toPrecision(12))} ${unit}`;
}

/** @param row Has {@link PROFILE_COLUMNS}. */
export function describeProfile(
  { release, snapshot }: Pick<RequestScope, 'release' | 'snapshot'>,
  resolved: ResolvedGene,
  row: SearchRow,
): GeneProfile {
  const { gene } = resolved;
  const list = (column: ColumnId) => [...listOf(row.get(column))];
  const secretome = readSecretome(snapshot, row);
  const proteinClasses = list(COLUMN.proteinClasses);
  const immunoassay = numberOf(row.get(COLUMN.immunoassay));
  const massSpec = numberOf(row.get(COLUMN.massSpec));
  const blood = {
    ...(immunoassay !== undefined && {
      immunoassay_amount: readableAmount(immunoassay),
      immunoassay_pg_per_l: immunoassay,
    }),
    ...(massSpec !== undefined && {
      mass_spec_amount: readableAmount(massSpec),
      mass_spec_pg_per_l: massSpec,
    }),
  };
  return {
    ...geneIdentity(resolved),
    synonyms: [...gene.synonyms],
    ...given({ chromosome: textOf(row.get(COLUMN.chromosome)) }),
    protein_classes: proteinClasses,
    biological_processes: list(COLUMN.processes),
    molecular_functions: list(COLUMN.functions),
    // HPA repeats two of the protein classes here, such as FDA approved drug targets.
    disease_involvement: list(COLUMN.diseases).filter((name) => !proteinClasses.includes(name)),
    ...given({
      protein_evidence: textOf(row.get(COLUMN.evidence)),
      secretome_location: secretome.location,
      secretome_function: secretome.function,
    }),
    ...(Object.keys(blood).length > 0 && { blood_concentration: blood }),
    main_locations: list(COLUMN.mainLocations),
    additional_locations: list(COLUMN.additionalLocations),
    ...given({
      location_reliability: textOf(row.get(COLUMN.locationReliability)),
      staining_reliability: textOf(row.get(STAINING_RELIABILITY_COLUMN)),
    }),
    antibody_ids: [...gene.antibodies],
    clusters: CLUSTER_RESOURCES.flatMap((resource) => {
      const cluster = textOf(row.get(CLUSTER_COLUMN[resource]));
      if (cluster === undefined) return [];
      return {
        resource,
        cluster,
        ...given({ search: clusterSearch(snapshot, resource, cluster) }),
      };
    }),
    classes: CLASS_LISTS.flatMap((classList) => describeClass(row, classList)),
    ...given({ partner_count: numberOf(row.get(COLUMN.partners)) }),
    page_url: genePageUrl(release, gene),
  };
}

function clusterSearch(
  snapshot: Snapshot,
  resource: ClusterResource,
  cluster: string,
): string | undefined {
  const match = CLUSTER_TEXT.exec(cluster);
  if (!match) return;
  const field = CLUSTER_FIELD[resource];
  const value = `${match[1]}:${match[2]}`;
  return snapshot.fields.get(field)?.slots[0]?.values?.includes(value)
    ? `${field}:${value}`
    : undefined;
}

function describeClass(
  row: SearchRow,
  { amongNeurons, source }: ClassList,
): GeneProfile['classes'] {
  const {
    class: name,
    distribution,
    elevatedIn,
    score,
    tau,
  } = readClass(row, source, amongNeurons);
  if (name === undefined) return [];
  const { unit } = SOURCES[source];
  return [
    {
      source,
      ...(amongNeurons && { among_neurons: true }),
      class: name,
      ...given({ distribution, score, tau }),
      ...(elevatedIn.length > 0 && { elevated: elevatedIn.map((entry) => ({ ...entry, unit })) }),
    },
  ];
}
