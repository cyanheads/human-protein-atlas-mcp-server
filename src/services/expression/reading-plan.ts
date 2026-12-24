/**
 * @fileoverview Which sources a call reads, and what each focus name is in each of
 * them: the same word can be a tissue in one source and a cell type in another.
 * @module services/expression/reading-plan
 */

import type { McpError } from '@cyanheads/mcp-ts-core/errors';
import { fold } from '@/services/vocabulary/fold.js';
import { findHint } from '@/services/vocabulary/name-aliases.js';
import { createNameList, missName, unknownName } from '@/services/vocabulary/name-resolver.js';
import { missClassed, multiplexFilter } from '@/services/vocabulary/places.js';
import { LIVE_SOURCES, VALUE_SOURCES, type ValueSource } from '@/services/vocabulary/sources.js';
import { findStandIn } from '@/services/vocabulary/stand-ins.js';
import type { FoundName, NameList, NameMiss, Snapshot } from '@/services/vocabulary/types.js';
import { everyOne, oneOf } from '@/utils/word-lists.js';

const DEFAULT_SOURCE: ValueSource = 'tissue_rna';

/** One focus name as a source has it. */
export interface FocusName {
  /** `cell_type` only in staining, whose entries have a tissue and a cell type. */
  readonly kind: 'cell_type' | 'name';
  /** As the source spells it. */
  readonly value: string;
}

/** A focus name that a source doesn't have. */
export interface FocusMiss {
  /** As the caller wrote it. */
  readonly name: string;
  /** How the source splits or pools it. */
  readonly note?: string;
  readonly source: ValueSource;
  /** What the source holds in its place. */
  readonly useInstead?: string;
}

export interface ReadingPlan {
  /** Each source's focus, in the order asked. A source without one has no entry. */
  readonly focus: ReadonlyMap<ValueSource, readonly FocusName[]>;
  readonly missing: readonly FocusMiss[];
  /** Sentences for the caller about names that were read differently, or nowhere. */
  readonly notices: readonly string[];
  readonly sources: readonly ValueSource[];
}

/**
 * Settles the sources and finds the focus in them. Without named sources, a focus
 * selects every live source that has one of its names. The data files are read only
 * when the caller names them.
 *
 * @throws {McpError} `unknown_name` for a focus name that no source has.
 */
export function planReading(
  snapshot: Snapshot,
  asked: readonly string[] = [],
  named?: readonly ValueSource[],
): ReadingPlan {
  const found = new Map(
    VALUE_SOURCES.map((source) => [source, findFocus(snapshot, source, asked)]),
  );
  const holdersOf = (name: string) =>
    VALUE_SOURCES.filter((source) => found.get(source)?.has(name));

  const unknown = asked.filter((name) => holdersOf(name).length === 0);
  if (unknown.length > 0) throw unknownFocus(snapshot, named ?? LIVE_SOURCES, unknown);

  const holding = LIVE_SOURCES.filter((source) => found.get(source)?.size);
  const sources = named ?? (holding.length > 0 ? holding : [DEFAULT_SOURCE]);

  const focus = new Map<ValueSource, readonly FocusName[]>();
  const missing: FocusMiss[] = [];
  for (const source of sources) {
    const inSource = found.get(source);
    if (inSource?.size) focus.set(source, distinct([...inSource.values()].flat()));
    for (const name of asked) {
      if (inSource?.has(name)) continue;
      const useInstead = findStandIn(snapshot, source, name);
      const note =
        useInstead === undefined ? findHint(snapshot.names.values[source], name)?.note : undefined;
      missing.push({
        source,
        name,
        ...(useInstead !== undefined && { useInstead }),
        ...(note !== undefined && { note }),
      });
    }
  }

  const unread = asked.filter(
    (name) => !holdersOf(name).some((holder) => sources.includes(holder)),
  );
  return {
    sources,
    focus,
    missing,
    notices: [
      ...describeAliases(sources.flatMap((source) => [...(found.get(source) ?? [])])),
      ...unread.map(
        (name) =>
          `"${name}" is in none of the sources read. To rank it, name ${oneOf.format(holdersOf(name))} in sources.`,
      ),
    ],
  };
}

interface FoundFocus extends FocusName {
  readonly how: FoundName['how'];
}

/** The names one source has, by what the caller wrote. */
function findFocus(
  { names }: Snapshot,
  source: ValueSource,
  asked: readonly string[],
): Map<string, FoundFocus[]> {
  const lists: readonly (readonly [FocusName['kind'], NameList])[] = [
    ['name', names.values[source]],
    ...(source === 'tissue_protein_ihc' ? [['cell_type', names.stainedCellTypes] as const] : []),
  ];
  return new Map(
    asked.flatMap((name) => {
      const found = lists.flatMap(([kind, list]) => {
        const match = list.find(name);
        return match ? { kind, value: match.entry.value, how: match.how } : [];
      });
      return found.length > 0 ? [[name, found]] : [];
    }),
  );
}

/** `heart` and `heart muscle` are one name. */
const distinct = (names: readonly FocusName[]): FocusName[] => [
  ...new Map(names.map(({ kind, value }) => [`${kind} ${value}`, { kind, value }])).values(),
];

// ── What to tell the caller ─────────────────────────────────────────────

function describeAliases(found: readonly (readonly [string, readonly FoundFocus[]])[]): string[] {
  const readAs = found.flatMap(([name, matches]) =>
    matches.flatMap(({ how, value }) => (how === 'alias' ? `"${name}" as ${value}` : [])),
  );
  return readAs.length > 0 ? [`Read ${everyOne.format(new Set(readAs))}.`] : [];
}

function unknownFocus(
  snapshot: Snapshot,
  sources: readonly ValueSource[],
  [name = '', ...others]: readonly string[],
): McpError {
  const lists: NameList[] = sources.map((source) => snapshot.names.values[source]);
  if (sources.includes('tissue_protein_ihc')) lists.push(snapshot.names.stainedCellTypes);

  const filter = multiplexFilter(snapshot, name);
  const more = [
    ...(filter ? [`For ${name} alone, call hpa_search_genes with ${filter}.`] : []),
    ...(others.length > 0
      ? [`No source has ${oneOf.format(others.map((other) => `"${other}"`))} either.`]
      : []),
  ];
  const miss =
    explainedMiss(lists, name) ?? missClassed(snapshot, name) ?? nearestMiss(lists, name);
  return unknownName('focus', miss, more.join(' ') || undefined);
}

/** The first miss that says how HPA splits or pools the name. */
const explainedMiss = (lists: readonly NameList[], name: string): NameMiss | undefined =>
  lists.map((list) => missName(list, name)).find(({ note }) => note !== undefined);

/**
 * The nearest names of all lists together. Cell lines come last, because their short
 * codes are near any short word.
 */
function nearestMiss(lists: readonly NameList[], name: string): NameMiss {
  const [only, ...others] = lists.map((list) => missName(list, name));
  if (only && others.length === 0) return only;

  const isLines = ({ topic }: NameList) => topic === 'cell_lines';
  for (const group of [lists.filter((list) => !isLines(list)), lists.filter(isLines)]) {
    const topic = group[0]?.topic;
    if (topic === undefined) continue;
    // Several sources share a name, and some differ only in capitals.
    const entries = new Map(
      group.flatMap((list) => list.entries).map((entry) => [fold(entry.value), entry]),
    );
    const { nearest } = missName(createNameList(topic, [...entries.values()]), name);
    const [first] = nearest;
    if (first === undefined) continue;
    return {
      kind: 'miss',
      value: name,
      nearest,
      topic: group.find((list) => list.find(first))?.topic ?? topic,
    };
  }
  return { kind: 'miss', value: name, nearest: [], topic: only?.topic ?? 'tissues' };
}
