/**
 * @fileoverview What a search shows of each gene: the columns to ask for, and a row
 * of the answer made from them.
 * @module mcp-server/tools/search/search-rows
 */

import { genePageUrl } from '@/mcp-server/shared/credits.js';
import { classColumns, readClass } from '@/mcp-server/shared/gene-classes.js';
import { geneIdentity } from '@/mcp-server/shared/schemas.js';
import { readSecretome, SECRETOME_COLUMN } from '@/mcp-server/shared/secretome.js';
import { describeSurvivalResults } from '@/mcp-server/shared/survival.js';
import { describeTumorChanges } from '@/mcp-server/shared/tumor-changes.js';
import { listOf, textOf } from '@/services/atlas/column-values.js';
import type { SearchRow } from '@/services/atlas/types.js';
import {
  type Cohort,
  readSurvival,
  survivalCohorts,
  type TumorChange,
} from '@/services/cancer/gene-evidence.js';
import type { ClassList } from '@/services/gene-search/class-filters.js';
import { columnsOfPlace, measureAt, toPlaceValue } from '@/services/gene-search/place-values.js';
import type { GeneSearch } from '@/services/gene-search/plan-search.js';
import {
  type ClassSource,
  LIVE_SOURCES,
  type LiveSource,
  SOURCES,
} from '@/services/vocabulary/sources.js';
import type { ColumnId, Place, ResolvedGene, Snapshot } from '@/services/vocabulary/types.js';
import { given } from '@/utils/given.js';
import type { GeneRow } from './search-output.js';

const PROTEIN_CLASSES: ColumnId = 'pc';
const MAIN_LOCATIONS: ColumnId = 'scml';
const ADDITIONAL_LOCATIONS: ColumnId = 'scal';
const LOCATION_RELIABILITY: ColumnId = 'relce';

const PREDICTED_MEMBRANE = 'Predicted membrane proteins';
const PLASMA_MEMBRANE = 'Plasma membrane';

/** A place whose source holds values. */
type ValuePlace = Place & { readonly source: LiveSource };

export interface ShownFields {
  readonly classes: readonly ClassList[];
  /** Of the cancers `prognostic` searches. Undefined without that filter. */
  readonly cohorts?: readonly Cohort[];
  readonly places: readonly ValuePlace[];
}

/** What the filters and the sort looked at comes first, then the classes asked for. */
export function chooseFields(
  { classFilters, limits, sort, survival }: GeneSearch,
  showClasses: readonly ClassSource[],
): ShownFields {
  const limited = limits.map(({ place }) => place).filter(hasValues);
  const filtered = classFilters.flatMap(({ clause }) => clause.place ?? []).filter(hasValues);
  const classes: ClassList[] = [
    ...classFilters,
    ...(sort.by === 'number' && sort.classList ? [sort.classList] : []),
    ...[
      ...limited.flatMap(({ source }) => (source === 'tissue_protein_ihc' ? [] : source)),
      ...showClasses,
    ].map((source) => ({ amongNeurons: false, source })),
  ];
  return {
    places: distinct([...filtered, ...limited], ({ name, source }) => `${source} ${name}`),
    classes: distinct(classes, ({ amongNeurons, source }) => `${source} ${amongNeurons}`),
    ...(survival && { cohorts: survivalCohorts(survival.cancers) }),
  };
}

const hasValues = (place: Place): place is ValuePlace =>
  LIVE_SOURCES.some((source) => source === place.source);

/** The first item of each key. */
function distinct<T>(items: readonly T[], keyOf: (item: T) => string): T[] {
  const byKey = new Map<string, T>();
  for (const item of items) if (!byKey.has(keyOf(item))) byKey.set(keyOf(item), item);
  return [...byKey.values()];
}

export const columnsToShow = ({
  classes,
  cohorts = [],
  places,
}: ShownFields): readonly ColumnId[] => [
  ...new Set([
    PROTEIN_CLASSES,
    MAIN_LOCATIONS,
    ADDITIONAL_LOCATIONS,
    LOCATION_RELIABILITY,
    SECRETOME_COLUMN,
    ...classes.flatMap(({ amongNeurons, source }) => classColumns(source, amongNeurons)),
    ...places.flatMap(columnsOfPlace),
    ...cohorts.map(({ column }) => column),
  ]),
];

/**
 * @param row Has the columns of {@link columnsToShow}.
 * @param changes In the cancers `tumor_protein` searches. Undefined when they weren't read.
 * @throws {McpError} `upstream_changed` for a survival result in another form.
 */
export function describeGene(
  snapshot: Snapshot,
  resolved: ResolvedGene,
  row: SearchRow,
  { classes, cohorts, places }: ShownFields,
  changes?: readonly TumorChange[],
): GeneRow {
  const { inputs = [], ...identity } = geneIdentity(resolved);
  const proteinClasses = listOf(row.get(PROTEIN_CLASSES));
  const main = listOf(row.get(MAIN_LOCATIONS));
  const additional = listOf(row.get(ADDITIONAL_LOCATIONS));
  const locations = [...main, ...additional];
  return {
    ...identity,
    ...(inputs.some((input) => input !== identity.symbol) && { inputs }),
    protein_classes: [...proteinClasses],
    classes: classes.flatMap((list) => describeClass(row, list)),
    values: places.map((place) => {
      const measured = measureAt(row, place);
      return {
        source: place.source,
        name: place.name,
        ...(measured !== undefined && toPlaceValue(place, measured)),
        unit: SOURCES[place.source].unit,
      };
    }),
    ...(cohorts && { survival: describeSurvivalResults(readSurvival(row, cohorts).results) }),
    ...(changes && { tumor_protein: describeTumorChanges(changes) }),
    ...(main.length > 0 && { main_locations: [...main] }),
    ...(additional.length > 0 && { additional_locations: [...additional] }),
    ...given({
      location_reliability: textOf(row.get(LOCATION_RELIABILITY)),
      secretome_location: readSecretome(snapshot, row).location,
    }),
    predicted_membrane: proteinClasses.includes(PREDICTED_MEMBRANE),
    ...(locations.length > 0 && {
      stained_plasma_membrane: locations.includes(PLASMA_MEMBRANE),
    }),
    page_url: genePageUrl(snapshot.release, resolved.gene),
  };
}

function describeClass(row: SearchRow, { amongNeurons, source }: ClassList): GeneRow['classes'] {
  const { class: name, elevatedIn, score } = readClass(row, source, amongNeurons);
  if (name === undefined) return [];
  return [
    {
      source,
      ...(amongNeurons && { among_neurons: true }),
      class: name,
      ...given({ score }),
      ...(elevatedIn.length > 0 && { elevated_in: elevatedIn.map((entry) => entry.name) }),
    },
  ];
}
