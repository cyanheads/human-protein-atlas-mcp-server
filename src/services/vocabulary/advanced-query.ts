/**
 * @fileoverview Checks a search string the caller wrote in HPA's own syntax.
 * @module services/vocabulary/advanced-query
 */

import { type McpError, validationError } from '@cyanheads/mcp-ts-core/errors';
import { everyOne, oneOf } from '@/utils/word-lists.js';
import { CLASS_GROUPS } from './class-groups.js';
import { fold } from './fold.js';
import { createNameList, missName } from './name-resolver.js';
import type {
  Clause,
  DependentSlotValues,
  NameList,
  ParsedQuery,
  SearchField,
  SearchFieldSlot,
  Snapshot,
} from './types.js';

const ANY = 'Any';

const JOINER = /\s+(AND\s+NOT|AND|NOT)\s+/;
const LEADING_NOT = /^NOT\s+/;
const DANGLING_JOINER = /(?:^|\s)(AND|NOT)$/;
const LOWER_CASE_JOINER = /\s(and|or|not)\s+([a-z_]+):/;

interface FieldRule {
  /** Explicit `Any` accepted in these slots even if not listed in HPA's AJAX options. */
  readonly acceptAnyInSlots?: readonly number[];
  /** Allow skipping parent slots and matching across the union of all parents' values. */
  readonly allowSkipParentInSlot?: number;
  /** Exception where omitting `requireSlot` is accepted by HPA (`normal_expression:<tissue>;Any`, `protein_class:<class>`). */
  readonly allowWithoutRequired?: (chosen: ReadonlyMap<number, readonly string[]>) => boolean;
  /** Slots where `Any` cannot be combined with concrete values in a comma list. */
  readonly anyOnlyAloneInSlots?: readonly number[];
  /** When this slot is skipped before a later slot, emit `Any` in its place. */
  readonly insertAnyWhenSkipped?: number;
  /** Slots that cannot be skipped over when matching a value to a later slot. */
  readonly noSkip?: readonly number[];
  /** Slot index that must be present unless `allowWithoutRequired` holds. */
  readonly requireSlot?: number;
  /** When a parent slot holds `Any`, match across the union of all parents' values (excluding `Any`). */
  readonly unionOnAnyParentInSlot?: number;
}

const FIELD_RULES: ReadonlyMap<string, FieldRule> = new Map<string, FieldRule>([
  [
    'protein_class',
    {
      acceptAnyInSlots: [0, 1],
      anyOnlyAloneInSlots: [0],
      allowSkipParentInSlot: 1,
      unionOnAnyParentInSlot: 1,
      requireSlot: 1,
      allowWithoutRequired: (chosen) => Boolean(chosen.get(0)?.some((cls) => cls !== ANY)),
    },
  ],
  [
    'uniprot_keyword',
    {
      acceptAnyInSlots: [0],
      anyOnlyAloneInSlots: [0],
      unionOnAnyParentInSlot: 1,
      requireSlot: 1,
    },
  ],
  [
    'normal_expression',
    {
      noSkip: [0],
      acceptAnyInSlots: [1],
      requireSlot: 2,
      allowWithoutRequired: (chosen) => {
        const tissues = chosen.get(0);
        const cells = chosen.get(1);
        return Boolean(tissues?.some((tissue) => tissue !== ANY) && cells?.includes(ANY));
      },
    },
  ],
  ['st_niche_category', { noSkip: [0], requireSlot: 2 }],
  ['ce_enriched', { noSkip: [0], acceptAnyInSlots: [1], insertAnyWhenSkipped: 1 }],
  ['conservation_category', { requireSlot: 1 }],
  ['conservation_overlap', { noSkip: [0, 1], requireSlot: 2 }],
]);

/**
 * Reads `field:value;value AND field:value NOT field:value`. Values come out as HPA
 * spells them, and a value of a field without a closed list as the caller did.
 *
 * @throws {McpError} `bad_query` for an unknown field or value, or OR between fields.
 */
export function parseAdvancedQuery(snapshot: Snapshot, text: string): ParsedQuery {
  // An address can't hold one.
  if (!text.isWellFormed()) {
    throw badQuery(
      'advanced_query holds half of a two-part character, such as a cut emoji. Remove it.',
    );
  }
  const clauses: Clause[] = [];
  const unchecked: { field: string; value: string }[] = [];
  for (const { negated, term } of splitTerms(snapshot, text)) {
    const { field, body } = readField(snapshot, term);
    const { parts, usesBundledOptions } = readParts(snapshot, field, body);
    const open = parts.flatMap((part) => (part.checked ? [] : part.values));
    const unknownParent = parts.some((part) => part.unknownParent);
    unchecked.push(...open.map((value) => ({ field: field.name, value })));

    const query = `${negated ? 'NOT ' : ''}${field.name}:${parts.map(({ values }) => values.join(',')).join(';')}`;
    const notice = buildOpenNotice(snapshot, field.name, open, unknownParent);
    clauses.push({
      filter: 'advanced_query',
      text: query,
      applied: `advanced_query "${query}"`,
      ...(notice && { notice }),
      ...(usesBundledOptions && { usesBundledOptions: true as const }),
    });
  }
  return { clauses, unchecked };
}

function buildOpenNotice(
  snapshot: Snapshot,
  fieldName: string,
  open: readonly string[],
  unknownParent: boolean,
): string | undefined {
  if (open.length === 0) return;
  const quoted = everyOne.format(open.map((value) => `"${value}"`));
  const verb = open.length === 1 ? 'was' : 'were';
  if (unknownParent) {
    return `Dependent search values are from release ${snapshot.dependentOptionsRelease.version} and HPA now serves ${snapshot.release.version}, so ${quoted} for ${fieldName} ${verb} not checked. HPA answers a value it doesn't know with no genes.`;
  }
  return `${fieldName} takes any text here, so ${quoted} ${verb} not checked. HPA answers a value it doesn't know with no genes.`;
}

function splitTerms(snapshot: Snapshot, text: string): { negated: boolean; term: string }[] {
  const query = text.trim();
  const dangling = DANGLING_JOINER.exec(query)?.[1];
  if (dangling) throw badQuery(`advanced_query ends with ${dangling}, and nothing follows it.`);

  // The odd pieces are the joiners between the terms.
  const pieces = query.replace(LEADING_NOT, '').split(JOINER);
  return pieces.flatMap((piece, index) => {
    if (index % 2 === 1) return [];
    const term = piece.trim();
    if (/\sOR\s/.test(term)) {
      throw badQuery(
        'advanced_query joins fields with OR, which HPA has no form for. For alternatives inside one field, separate its values with commas.',
      );
    }
    const [, word, next = ''] = LOWER_CASE_JOINER.exec(term) ?? [];
    if (word && snapshot.fields.has(next)) {
      throw badQuery(
        word === 'or'
          ? 'advanced_query joins fields with "or", which HPA has no form for. For alternatives inside one field, separate its values with commas.'
          : `advanced_query joins fields with "${word}". Write it in capitals: ${word.toUpperCase()}.`,
      );
    }
    const joiner = index === 0 ? (LEADING_NOT.exec(query)?.[0] ?? '') : pieces[index - 1];
    return { negated: joiner?.includes('NOT') ?? false, term };
  });
}

function readField(snapshot: Snapshot, term: string): { body: string; field: SearchField } {
  const colon = term.indexOf(':');
  if (colon === -1) {
    throw badQuery(
      `"${term}" in advanced_query names no field. Write field:value, such as gene_name:${/^\w+$/.test(term) ? term : 'EGFR'}, or pass the words as query.`,
      { value: term },
    );
  }
  const name = term.slice(0, colon).trim();
  const names = createSearchNameList(snapshot.fields.keys());
  const known = names.find(name)?.entry.value;
  const field = known === undefined ? undefined : snapshot.fields.get(known);
  if (!field) {
    if (name === 'sort_by') {
      throw badQuery('advanced_query cannot hold sort_by. Use the sort input for the order.', {
        field: name,
      });
    }
    const { nearest } = missName(names, name);
    throw badQuery(
      `"${name}" is not a field that advanced_query accepts.${suggest(nearest)}`,
      { field: name, nearest },
      nearest,
    );
  }
  return { field, body: term.slice(colon + 1) };
}

// ── Values ──────────────────────────────────────────────────────────────

interface QueryPart {
  /** False for a part that takes free text or whose parent is absent from bundled options. */
  readonly checked: boolean;
  readonly slotIndex: number;
  readonly unknownParent?: boolean;
  readonly values: string[];
}

/** A value read off the start of a text, with the text's length it took up. */
interface ReadValue {
  readonly checked: boolean;
  readonly fromBundled: boolean;
  readonly length: number;
  readonly slotIndex: number;
  readonly unknownParent?: boolean;
  readonly value: string;
}

type ResolvedSlot =
  | { readonly kind: 'open' }
  | {
      readonly fromBundled: boolean;
      readonly kind: 'list';
      readonly parentLabel?: string;
      readonly values: readonly string[];
    }
  | { readonly fromBundled: boolean; readonly kind: 'no_values'; readonly parentLabel: string }
  | { readonly fromBundled: boolean; readonly kind: 'unknown_parent'; readonly parentLabel: string }
  | { readonly kind: 'needs_parent' };

/**
 * Reads `value,value;value`. HPA's form leaves out a part nobody chose, so a value
 * can belong to a later part than its position says. Blank values and parts are left
 * out here too.
 */
function readParts(
  snapshot: Snapshot,
  field: SearchField,
  body: string,
): { parts: QueryPart[]; usesBundledOptions: boolean } {
  let rest = body.replace(/^[\s,;]+|[\s,;]+$/g, '');
  if (rest === '') {
    throw badQuery(`${field.name} in advanced_query has no value.`, { field: field.name });
  }
  const rule = FIELD_RULES.get(field.name);
  const parts: QueryPart[] = [];
  const chosen = new Map<number, string[]>();
  let usesBundledOptions = false;
  let slotIndex = 0;
  /** The part a comma continues. */
  let current: QueryPart | undefined;

  while (rest !== '') {
    if (slotIndex >= field.slots.length) {
      throw badQuery(
        `${field.name} takes ${field.slots.length === 1 ? 'one part' : `${field.slots.length} parts (${orderOf(field)})`}, separated by semicolons, and "${rest}" is one too many.`,
        { field: field.name, value: rest },
      );
    }
    const read = readValue(field, slotIndex, current !== undefined, chosen, rule, rest);
    if (!read)
      throw unknownValue(snapshot, field, slotIndex, current !== undefined, chosen, rule, rest);

    if (
      !current &&
      rule?.insertAnyWhenSkipped !== undefined &&
      slotIndex <= rule.insertAnyWhenSkipped &&
      rule.insertAnyWhenSkipped < read.slotIndex
    ) {
      parts.push({ slotIndex: rule.insertAnyWhenSkipped, checked: true, values: [ANY] });
      chosen.set(rule.insertAnyWhenSkipped, [ANY]);
    }

    if (!current) {
      current = {
        slotIndex: read.slotIndex,
        checked: read.checked,
        ...(read.unknownParent && { unknownParent: true }),
        values: [],
      };
      parts.push(current);
    } else if (
      rule?.anyOnlyAloneInSlots?.includes(read.slotIndex) &&
      (read.value === ANY || current.values.includes(ANY))
    ) {
      throw badQuery(
        `${field.name} (${field.slots[read.slotIndex]?.label ?? `part ${read.slotIndex + 1}`}) cannot combine Any with another value in the same part. Pass Any alone or list specific values.`,
        { field: field.name, value: read.value },
      );
    }
    current.values.push(read.value);
    const held = chosen.get(read.slotIndex);
    if (held) held.push(read.value);
    else chosen.set(read.slotIndex, [read.value]);

    if (read.fromBundled) usesBundledOptions = true;
    slotIndex = read.slotIndex;
    rest = rest.slice(read.length);
    const [separators = ''] = /^[\s,;]+/.exec(rest) ?? [];
    if (separators.includes(';')) {
      current = undefined;
      slotIndex++;
    }
    rest = rest.slice(separators.length);
  }

  if (
    rule?.requireSlot !== undefined &&
    !chosen.has(rule.requireSlot) &&
    !rule.allowWithoutRequired?.(chosen)
  ) {
    const required = field.slots[rule.requireSlot];
    const detail =
      field.name === 'normal_expression'
        ? `${field.name} requires ${required?.label ?? 'Expression'} (${orderOf(field)}, or Tissue;Any).`
        : `${field.name} requires ${required?.label ?? `part ${rule.requireSlot + 1}`}. The parts stand in the order ${orderOf(field)}.`;
    throw badQuery(detail, { field: field.name });
  }

  return { parts, usesBundledOptions };
}

function readValue(
  field: SearchField,
  firstIndex: number,
  continuing: boolean,
  chosen: ReadonlyMap<number, readonly string[]>,
  rule: FieldRule | undefined,
  text: string,
): ReadValue | undefined {
  const end = continuing ? firstIndex + 1 : field.slots.length;
  for (let index = firstIndex; index < end; index++) {
    const resolved = resolveSlotOptions(field, index, chosen, rule);
    if (resolved.kind === 'open') {
      const value = upTo(text, /;/);
      return {
        value: value.trim(),
        length: value.length,
        slotIndex: index,
        checked: false,
        fromBundled: false,
      };
    }
    if (resolved.kind === 'unknown_parent') {
      const value = upTo(text, /[,;]/);
      return {
        value: value.trim(),
        length: value.length,
        slotIndex: index,
        checked: false,
        unknownParent: true,
        fromBundled: resolved.fromBundled,
      };
    }
    if (resolved.kind === 'list') {
      const listed = readListed(resolved.values, text);
      if (listed) {
        return { ...listed, slotIndex: index, checked: true, fromBundled: resolved.fromBundled };
      }
    }
    if (resolved.kind === 'no_values' && rule?.acceptAnyInSlots?.includes(index)) {
      const listed = readListed([ANY], text);
      if (listed) {
        return { ...listed, slotIndex: index, checked: true, fromBundled: resolved.fromBundled };
      }
    }
    if (!continuing && rule?.noSkip?.includes(index)) break;
  }
  return;
}

/**
 * Resolves the values accepted by `field.slots[slotIndex]` given the earlier slots
 * already chosen in this clause.
 */
function resolveSlotOptions(
  field: SearchField,
  slotIndex: number,
  chosen: ReadonlyMap<number, readonly string[]>,
  rule: FieldRule | undefined,
): ResolvedSlot {
  const slot = field.slots[slotIndex];
  if (!slot) return { kind: 'needs_parent' };
  if (slot.values) {
    const values =
      rule?.acceptAnyInSlots?.includes(slotIndex) && !slot.values.includes(ANY)
        ? [...slot.values, ANY]
        : slot.values;
    return { kind: 'list', values, fromBundled: slot.fromBundled === true };
  }
  if (!slot.dependent) return { kind: 'open' };

  const { byParent, parents } = slot.dependent;

  // `normal_expression` allows skipping Cell type (`Liver;High`, `Colon;Ascending`):
  // union the expression levels of the chosen tissue's cell types.
  if (field.name === 'normal_expression' && slotIndex === 2 && !chosen.has(1) && chosen.has(0)) {
    return resolveSkippedNormalExpression(
      field,
      chosen.get(0) ?? [],
      byParent,
      slot.fromBundled === true,
    );
  }

  // `protein_class` accepts standalone subclasses without naming a parent class.
  if (
    rule?.allowSkipParentInSlot === slotIndex &&
    parents.every((parentIndex) => !chosen.has(parentIndex))
  ) {
    return {
      kind: 'list',
      values: unionDependentValues(byParent),
      fromBundled: slot.fromBundled === true,
    };
  }

  const parentLists: (readonly string[])[] = [];
  for (const parentIndex of parents) {
    const picked = chosen.get(parentIndex);
    if (!picked || picked.length === 0) return { kind: 'needs_parent' };
    parentLists.push(picked);
  }

  const parentLabel = parentLists.map((list) => list.join(', ')).join('; ');
  const fromBundled = isBundledChoice(field, slot, parents, parentLists);

  if (
    rule?.unionOnAnyParentInSlot === slotIndex &&
    parentLists.some((list) => list.length === 1 && list[0] === ANY)
  ) {
    return { kind: 'list', values: unionDependentValues(byParent), parentLabel, fromBundled };
  }

  const keys = parentCombinations(parentLists);

  const values: string[] = [];
  let sawMissing = false;
  for (const key of keys) {
    const list = byParent.get(key);
    if (list === undefined) {
      sawMissing = true;
      continue;
    }
    values.push(...list);
  }

  if (sawMissing) {
    return { kind: 'unknown_parent', parentLabel, fromBundled };
  }
  if (values.length === 0) {
    return { kind: 'no_values', parentLabel, fromBundled };
  }
  if (rule?.acceptAnyInSlots?.includes(slotIndex) && !values.includes(ANY)) {
    values.push(ANY);
  }
  return { kind: 'list', values: [...new Set(values)], parentLabel, fromBundled };
}

function unionDependentValues(byParent: ReadonlyMap<string, readonly string[]>): string[] {
  const all = new Set<string>();
  for (const list of byParent.values()) {
    for (const item of list) {
      if (item !== ANY) all.add(item);
    }
  }
  return [...all];
}

function resolveSkippedNormalExpression(
  field: SearchField,
  tissues: readonly string[],
  levelsByCell: ReadonlyMap<string, readonly string[]>,
  fromBundled: boolean,
): ResolvedSlot {
  const cellsByTissue = field.slots[1]?.dependent?.byParent;
  if (!cellsByTissue) return { kind: 'needs_parent' };
  const cells: string[] = [];
  for (const tissue of tissues) {
    const list = cellsByTissue.get(tissue);
    if (list === undefined) {
      return { kind: 'unknown_parent', parentLabel: tissues.join(', '), fromBundled };
    }
    const specific = list.filter((cell) => cell !== ANY);
    cells.push(...(specific.length > 0 ? specific : list));
  }
  const levels = new Set<string>();
  for (const cell of cells) {
    for (const level of levelsByCell.get(cell) ?? []) levels.add(level);
  }
  if (levels.size === 0) {
    return { kind: 'unknown_parent', parentLabel: tissues.join(', '), fromBundled };
  }
  return { kind: 'list', values: [...levels], parentLabel: tissues.join(', '), fromBundled };
}

/**
 * `conservation_category` and `conservation_overlap` take their default `Tissue` branch
 * live from `homeHtml` and only bundle the `Brain` branch.
 */
function isBundledChoice(
  field: SearchField,
  slot: SearchFieldSlot,
  parents: readonly number[],
  parentLists: readonly (readonly string[])[],
): boolean {
  if (!slot.fromBundled) return false;
  if (field.name !== 'conservation_category' && field.name !== 'conservation_overlap') return true;
  const [parentIndex] = parents;
  const defaultParent =
    parentIndex !== undefined ? field.slots[parentIndex]?.values?.[0] : undefined;
  return !(
    parents.length === 1 &&
    defaultParent !== undefined &&
    parentLists[0]?.every((value) => value === defaultParent)
  );
}

function parentCombinations(lists: readonly (readonly string[])[]): string[] {
  let combos: string[] = [''];
  for (const [index, list] of lists.entries()) {
    combos = combos.flatMap((prefix) =>
      list.map((item) => (index === 0 ? item : `${prefix};${item}`)),
    );
  }
  return combos;
}

/**
 * The longest listed value the text starts with, since some values hold a comma or
 * a semicolon. A single value also matches by its folded form.
 */
function readListed(
  values: readonly string[],
  text: string,
): Pick<ReadValue, 'length' | 'value'> | undefined {
  const lower = text.toLowerCase();
  let longest: string | undefined;
  for (const value of values) {
    if (value.length <= (longest?.length ?? 0)) continue;
    if (lower.startsWith(value.toLowerCase()) && /^\s*(?:[,;]|$)/.test(text.slice(value.length))) {
      longest = value;
    }
  }
  if (longest !== undefined) return { value: longest, length: longest.length };

  const single = upTo(text, /[,;]/);
  const found = createSearchNameList(values).find(single);
  return found && { value: found.entry.value, length: single.length };
}

/** Field names, or the values of one, matched as `search_fields` lists them. */
export const createSearchNameList = (names: Iterable<string>): NameList =>
  createNameList(
    'search_fields',
    Array.from(names, (value) => ({ value })),
  );

function upTo(text: string, separator: RegExp): string {
  const end = text.search(separator);
  return end === -1 ? text : text.slice(0, end);
}

function unknownValue(
  snapshot: Snapshot,
  field: SearchField,
  slotIndex: number,
  continuing: boolean,
  chosen: ReadonlyMap<number, readonly string[]>,
  rule: FieldRule | undefined,
  text: string,
): McpError {
  const value = upTo(text, /[,;]/).trim();
  const slot = field.slots[slotIndex];
  const part = field.slots.length > 1 && slot ? ` (${slot.label})` : '';
  const resolved = resolveSlotOptions(field, slotIndex, chosen, rule);
  const stale = staleDependentNote(snapshot, 'fromBundled' in resolved && resolved.fromBundled);

  if (slot?.dependent && resolved.kind === 'no_values') {
    const other = describeOtherParents(slot.dependent, value);
    return badQuery(
      `"${value}" is not a value of ${field.name}${part} for ${resolved.parentLabel}: ${resolved.parentLabel} has no ${slot.label}.${other}${stale}`,
      { field: field.name, value, nearest: [] },
    );
  }

  if (slot?.dependent && resolved.kind === 'list' && fold(value) !== fold(ANY)) {
    const other = describeOtherParents(slot.dependent, value);
    if (other !== '') {
      const names = createSearchNameList(resolved.values);
      const { nearest } = missName(names, value);
      const forParent = resolved.parentLabel ? ` for ${resolved.parentLabel}` : '';
      return badQuery(
        `"${value}" is not a value of ${field.name}${part}${forParent}.${other}${suggest(nearest)}${stale}`,
        { field: field.name, value, nearest },
        nearest,
      );
    }
  }

  const forParent =
    resolved.kind === 'list' && resolved.parentLabel ? ` for ${resolved.parentLabel}` : '';
  const miss = `"${value}" is not a value of ${field.name}${part}${forParent}`;

  if (fold(value) !== fold(ANY)) {
    const holderIndex = field.slots.findIndex(
      (candidate, index) => index !== slotIndex && slotContainsValue(candidate, value),
    );
    const holder = holderIndex === -1 ? undefined : field.slots[holderIndex];
    if (holder) {
      const skippedAcceptAny =
        holderIndex > slotIndex &&
        field.slots
          .slice(slotIndex, holderIndex)
          .every((candidate, offset) => slotAcceptsAny(candidate, slotIndex + offset, rule));
      const open = skippedAcceptAny ? ', and Any leaves one open' : '';
      return badQuery(
        `${miss}, but one of its part ${holder.label}. The parts stand in the order ${orderOf(field)}${open}.`,
        { field: field.name, value, nearest: [] },
      );
    }
  }

  const candidateValues: string[] = [];
  const end = continuing ? slotIndex + 1 : field.slots.length;
  let anyBundled = false;
  for (let index = slotIndex; index < end; index++) {
    const candidate =
      index === slotIndex ? resolved : resolveSlotOptions(field, index, chosen, rule);
    if (candidate.kind === 'list') {
      candidateValues.push(...candidate.values);
      if (candidate.fromBundled) anyBundled = true;
    }
    if (!continuing && rule?.noSkip?.includes(index)) break;
  }

  const names = createSearchNameList(new Set(candidateValues));
  const group = classGroupOf(names, value);
  const nearest = group === undefined ? missName(names, value).nearest : [group];
  const staleNotice = staleDependentNote(snapshot, anyBundled);
  return badQuery(
    `${miss}.${group === undefined ? suggest(nearest) : ` HPA's class for it is ${group}.`}${staleNotice}`,
    { field: field.name, value, nearest },
    nearest,
  );
}

function slotContainsValue(slot: SearchFieldSlot, value: string): boolean {
  if (slot.values) return createSearchNameList(slot.values).find(value) !== undefined;
  if (!slot.dependent) return false;
  const all = new Set<string>();
  for (const list of slot.dependent.byParent.values()) {
    for (const item of list) all.add(item);
  }
  return createSearchNameList(all).find(value) !== undefined;
}

function slotAcceptsAny(
  slot: SearchFieldSlot,
  slotIndex: number,
  rule: FieldRule | undefined,
): boolean {
  return (rule?.acceptAnyInSlots?.includes(slotIndex) ?? false) || slotHasAny(slot);
}

function slotHasAny(slot: SearchFieldSlot): boolean {
  if (slot.values?.includes(ANY)) return true;
  if (!slot.dependent) return false;
  for (const list of slot.dependent.byParent.values()) {
    if (list.includes(ANY)) return true;
  }
  return false;
}

function describeOtherParents(dependent: DependentSlotValues, value: string): string {
  const holders: string[] = [];
  let canonical: string | undefined;
  for (const [parent, list] of dependent.byParent) {
    if (list.length === 0) continue;
    const found = createSearchNameList(list).find(value);
    if (!found) continue;
    canonical ??= found.entry.value;
    holders.push(parent);
  }
  if (holders.length === 0 || canonical === undefined) return '';
  const specific = holders.filter((parent) => !parent.split(';').includes(ANY));
  const shown = (specific.length > 0 ? specific : holders).map((parent) =>
    parent.replaceAll(';', '; '),
  );
  const verb = shown.length === 1 ? 'has' : 'have';
  const listed =
    shown.length <= 3
      ? everyOne.format(shown)
      : `${shown.slice(0, 3).join(', ')}, and ${shown.length - 3} more`;
  return ` ${listed} ${verb} "${canonical}".`;
}

const orderOf = ({ slots }: SearchField): string => slots.map(({ label }) => label).join('; ');

/** The group HPA classes a tissue in, when the list has it: cerebellum is in Brain. */
function classGroupOf(names: NameList, value: string): string | undefined {
  const key = fold(value);
  const groups = Object.values(CLASS_GROUPS).flat();
  const group = groups.find(({ members }) => members.some((member) => fold(member) === key));
  return group && names.find(group.group)?.entry.value;
}

const staleDependentNote = ({ dependentOptionsRelease, release }: Snapshot, isBundled: boolean) =>
  isBundled && release.version !== dependentOptionsRelease.version
    ? ` Dependent search values are from release ${dependentOptionsRelease.version} and HPA now serves ${release.version}, so this one may have changed.`
    : '';

const suggest = (nearest: readonly string[]) =>
  nearest.length > 0 ? ` Did you mean ${oneOf.format(nearest)}?` : '';

const badQuery = (
  message: string,
  data: { field?: string; nearest?: readonly string[]; value?: string } = {},
  literals: readonly string[] = [],
): McpError => validationError(message, { reason: 'bad_query', ...data }, { literals });
