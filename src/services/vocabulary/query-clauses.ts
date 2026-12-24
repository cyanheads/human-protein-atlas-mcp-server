/**
 * @fileoverview Turns the filters of a gene search into HPA's search string.
 * @module services/vocabulary/query-clauses
 */

import { type McpError, validationError } from '@cyanheads/mcp-ts-core/errors';
import { everyOne } from '@/utils/word-lists.js';
import { parseAdvancedQuery } from './advanced-query.js';
import type { CancerCrosswalkEntry } from './cancer-crosswalk.js';
import { listCancers, resolveCancer } from './cancers.js';
import {
  classCategories,
  KEYWORD_CATEGORIES,
  MAIN_LOCATION,
  PROGNOSIS,
  REGULATION,
  SECRETOME_LABELS,
} from './filter-values.js';
import { createNameList, requireName, resolveName, unknownName } from './name-resolver.js';
import {
  describeElsewhere,
  findGroup,
  findPlace,
  groupMembers,
  MAX_NAMED_MEMBERS,
} from './places.js';
import { listedNames } from './snapshot-names.js';
import { CLASS_FIELDS, type ClassSource, type LimitSource } from './sources.js';
import {
  type CancerLabels,
  type ClassLevel,
  type Clause,
  KEYWORD_TYPES,
  type KeywordType,
  type Place,
  type SearchFilters,
  type Snapshot,
} from './types.js';

type Filter<K extends keyof SearchFilters> = NonNullable<SearchFilters[K]>;

/** @throws {McpError} `unknown_name`, `cancer_not_covered`, or `bad_query`. */
export function buildClauses(snapshot: Snapshot, filters: SearchFilters): Clause[] {
  const {
    advancedQuery,
    elevatedIn,
    geneIds,
    keyword,
    location,
    prognostic,
    proteinClasses,
    secretedTo,
    stainedCellType,
    tumorProtein,
  } = filters;
  return [
    ...(elevatedIn ?? []).map((filter) => elevatedInClause(snapshot, filter)),
    ...(proteinClasses ?? []).map((name) => proteinClassClause(snapshot, name)),
    ...(keyword ? [keywordClause(snapshot, keyword)] : []),
    ...(location ? [locationClause(snapshot, location)] : []),
    ...(secretedTo ? [secretedToClause(secretedTo)] : []),
    ...(stainedCellType ? [stainedCellTypeClause(snapshot, stainedCellType)] : []),
    ...(prognostic ? [prognosticClause(prognostic)] : []),
    ...(tumorProtein ? [tumorProteinClause(tumorProtein)] : []),
    ...(geneIds ? [genesClause(geneIds)] : []),
    ...(advancedQuery ? parseAdvancedQuery(snapshot, advancedQuery).clauses : []),
  ];
}

/**
 * The columns behind one name of a value limit. A group such as Intestine is
 * accepted too, and stands for the highest of its tissues.
 *
 * @throws {McpError} `unknown_name`.
 */
export function resolvePlace(snapshot: Snapshot, source: LimitSource, name: string): Place {
  const values = snapshot.names.values[source];
  const found = values.find(name)?.entry.value ?? findGroup(source, name)?.group;
  const place = found === undefined ? undefined : findPlace(snapshot, source, found);
  if (place) return place;
  const match = resolveName(values, name);
  if (match.kind === 'hit') throw new Error(`No column holds ${match.entry.value} in ${source}.`);
  throw unknownName('value_limits', match, describeElsewhere(snapshot, name, 'values'));
}

// ── One clause per filter ───────────────────────────────────────────────

function elevatedInClause(
  snapshot: Snapshot,
  { source, name, level }: Filter<'elevatedIn'>[number],
): Clause {
  if (source === 'cancer_rna') return elevatedInCancerClause(name, level);
  const match = resolveName(snapshot.names.classes[source], name);
  if (match.kind === 'miss') {
    throw unknownName('elevated_in', match, describeElsewhere(snapshot, name, 'classes'));
  }
  const { value, group } = match.entry;
  const className = group ?? value;
  const { field, neurons } = CLASS_FIELDS[source];
  const searched =
    neurons && !listedNames(snapshot.fields, field).includes(className) ? neurons.field : field;
  const place = findPlace(snapshot, source, value);
  return {
    ...classClause(source, searched, [className], level),
    ...(place && { place }),
    ...(group && { notice: describeGroup(snapshot, source, value, group) }),
  };
}

function elevatedInCancerClause(name: string, level: ClassLevel): Clause {
  const { tcga } = requireCancer('elevated_in', name, 'RNA classes', 'tcga');
  return classClause(
    'cancer_rna',
    CLASS_FIELDS.cancer_rna.field,
    tcga.map(({ label }) => label),
    level,
  );
}

const classClause = (
  source: ClassSource,
  field: string,
  names: readonly string[],
  level: ClassLevel,
): Pick<Clause, 'applied' | 'filter' | 'text'> => ({
  filter: 'elevated_in',
  text: `${field}:${names.join(',')};${classCategories(source, level).join(',')}`,
  applied: `elevated_in ${quoteAll(names)} (${source}, ${level === 'any' ? 'any level' : level.replace('_', ' ')})`,
});

function describeGroup(
  snapshot: Snapshot,
  source: ClassSource,
  name: string,
  group: string,
): string {
  const others = groupMembers(snapshot, source, group).filter((member) => member !== name);
  const company =
    others.length === 0
      ? ''
      : `, with ${others.length > MAX_NAMED_MEMBERS ? `${others.length} other cell lines` : everyOne.format(others)}`;
  return `HPA classes ${name} under ${group}${company}.`;
}

function proteinClassClause(snapshot: Snapshot, name: string): Clause {
  const match = resolveName(snapshot.names.proteinClasses, name);
  if (match.kind === 'miss') {
    const type = keywordType(snapshot, name);
    throw unknownName(
      'protein_class',
      match,
      type && `It is a keyword: pass keyword { type: "${type}", value: "${name.trim()}" }.`,
    );
  }
  const { value } = match.entry;
  return {
    filter: 'protein_class',
    text: `protein_class:${value}`,
    applied: `protein_class "${value}"`,
  };
}

function keywordClause(snapshot: Snapshot, { type, value: name }: Filter<'keyword'>): Clause {
  const match = resolveName(snapshot.names.keywords[type], name);
  if (match.kind === 'miss') {
    const other = keywordType(snapshot, name);
    const proteinClass = snapshot.names.proteinClasses.find(name)?.entry.value;
    throw unknownName(
      'keyword',
      match,
      other
        ? `It is a keyword of type ${other}.`
        : proteinClass && `protein_class has "${proteinClass}".`,
    );
  }
  const { value } = match.entry;
  return {
    filter: 'keyword',
    text: `uniprot_keyword:${KEYWORD_CATEGORIES[type]};${value}`,
    applied: `keyword "${value}" (${type.replace('_', ' ')})`,
  };
}

const keywordType = (snapshot: Snapshot, name: string): KeywordType | undefined =>
  KEYWORD_TYPES.find((type) => snapshot.names.keywords[type].find(name));

function locationClause(snapshot: Snapshot, { name, mainOnly }: Filter<'location'>): Clause {
  const { value } = requireName(snapshot.names.locations, name, 'location').entry;
  return {
    filter: 'location',
    text: `subcell_location:${value}${mainOnly ? `;${MAIN_LOCATION}` : ''}`,
    applied: `location "${value}"${mainOnly ? ' (main location)' : ''}`,
  };
}

function secretedToClause(secretedTo: Filter<'secretedTo'>): Clause {
  const label = SECRETOME_LABELS[secretedTo];
  return {
    filter: 'secreted_to',
    text: `sa_location:${label}`,
    applied: `secreted_to "${label}"`,
  };
}

function stainedCellTypeClause(
  snapshot: Snapshot,
  { tissue: tissueName, cellType: cellTypeName }: Filter<'stainedCellType'>,
): Clause {
  const { names, multiplexTissues } = snapshot;
  const note = describeMultiplexRelease(snapshot);

  const tissueMatch = resolveName(names.multiplexTissues, tissueName);
  if (tissueMatch.kind === 'miss') throw unknownName('stained_cell_type', tissueMatch, note);
  const tissue = tissueMatch.entry.value;

  const panels = multiplexTissues.filter((panel) => panel.tissue === tissue);
  const cellTypes = [...new Set(panels.flatMap((panel) => panel.cellTypes))];
  const cellTypeMatch = resolveName(
    createNameList(
      'multiplex',
      cellTypes.map((value) => ({ value })),
      `${cellTypes.length} cell types that multiplex staining separates in ${tissue}`,
    ),
    cellTypeName,
  );
  if (cellTypeMatch.kind === 'miss') {
    const elsewhere = names.multiplexCellTypes.find(cellTypeName)?.entry.value;
    const holder = multiplexTissues.find((panel) => panel.cellTypes.includes(elsewhere ?? ''));
    const sentences = [holder && `${holder.tissue} has "${elsewhere}".`, note].filter(Boolean);
    throw unknownName('stained_cell_type', cellTypeMatch, sentences.join(' ') || undefined);
  }
  const cellType = cellTypeMatch.entry.value;

  // Two testis panels can separate the same cell type. A gene counts if either shows it.
  const holding = panels.filter((panel) => panel.cellTypes.includes(cellType));
  return {
    filter: 'stained_cell_type',
    text: `multiplex_tissue:${holding.map(({ panel }) => panel).join(',')};${tissue};${cellType}`,
    applied: `stained_cell_type "${cellType}" in "${tissue}"`,
  };
}

/**
 * A warning that multiplex names can be out of date: they come with the package,
 * also after HPA has published a newer release. Undefined while the two agree.
 */
export function describeMultiplexRelease({
  release,
  multiplexRelease,
}: Snapshot): string | undefined {
  if (release.version === multiplexRelease.version) return;
  return `Multiplex names are from release ${multiplexRelease.version} and HPA now serves ${release.version}, so this one may have changed.`;
}

/**
 * A warning that bundled dependent search-field values can be out of date once
 * HPA serves a newer release. Undefined while the two agree.
 */
export function describeDependentOptionsRelease({
  release,
  dependentOptionsRelease,
}: Snapshot): string | undefined {
  if (release.version === dependentOptionsRelease.version) return;
  return `Dependent search values are from release ${dependentOptionsRelease.version} and HPA now serves ${release.version}, so this one may have changed.`;
}

function prognosticClause({ cancer, direction, validatedOnly }: Filter<'prognostic'>): Clause {
  const { name, tcga } = requireCancer('prognostic', cancer, 'survival results', 'tcga');
  const cancers = tcga.filter(({ validated }) => validated || !validatedOnly);
  if (cancers.length === 0) {
    throw cancerNotCovered('prognostic', name, 'validation cohorts', (entry) =>
      entry.tcga.some(({ validated }) => validated),
    );
  }
  const labels = cancers.map(({ label }) => label);
  const directions = direction === 'any' ? (['favorable', 'unfavorable'] as const) : [direction];
  const verdicts = directions.flatMap((way) =>
    validatedOnly
      ? [PROGNOSIS[way].validated]
      : [PROGNOSIS[way].potential, PROGNOSIS[way].validated],
  );
  const details = [
    direction === 'any' ? 'any direction' : direction,
    ...(validatedOnly ? ['validated only'] : []),
  ];
  return {
    filter: 'prognostic',
    text: `prognostic:${labels.join(',')};${verdicts.join(',')}`,
    applied: `prognostic ${quoteAll(labels)} (${details.join(', ')})`,
    survival: { cancers, direction, validatedOnly },
  };
}

function tumorProteinClause({ cancer, direction }: Filter<'tumorProtein'>): Clause {
  const { cptac } = requireCancer(
    'tumor_protein',
    cancer,
    'comparisons of tumor and normal protein',
    'cptac',
  );
  const labels = cptac.map(({ label }) => label);
  const changes = direction === 'any' ? Object.values(REGULATION) : [REGULATION[direction]];
  return {
    filter: 'tumor_protein',
    text: `cancer_de_ms_cptac:${labels.join(',')};${changes.join(',')}`,
    applied: `tumor_protein ${quoteAll(labels)} (${direction === 'any' ? 'up or down' : direction})`,
    tumorProtein: { cancers: cptac, direction },
  };
}

function genesClause(geneIds: Filter<'geneIds'>): Clause {
  return {
    filter: 'genes',
    text: `external_id:${geneIds.join(',')}`,
    applied: `genes (${geneIds.length.toLocaleString('en-US')} listed)`,
  };
}

const quoteAll = (names: readonly string[]) => names.map((name) => `"${name}"`).join(', ');

// ── Cancers ─────────────────────────────────────────────────────────────

/** The labels of a cancer that has to be in one dataset. */
function requireCancer(
  field: string,
  value: string,
  what: string,
  dataset: 'cptac' | 'tcga',
): CancerLabels {
  const cancer = resolveCancer(value);
  if (cancer.kind === 'miss') throw unknownName(field, cancer);
  if (cancer[dataset].length > 0) return cancer;
  throw cancerNotCovered(field, cancer.name, what, (entry) => entry[dataset].length > 0);
}

/** @param isCovered Which cancers the data does hold, to name them. */
function cancerNotCovered(
  field: string,
  name: string,
  what: string,
  isCovered: (cancer: CancerCrosswalkEntry) => boolean,
): McpError {
  const covered = listCancers()
    .filter(isCovered)
    .map(({ plain }) => plain);
  return validationError(
    `HPA has no ${what} for ${name}. It has them for ${everyOne.format(covered)}.`,
    { reason: 'cancer_not_covered', field, value: name, covered },
    { literals: covered },
  );
}
