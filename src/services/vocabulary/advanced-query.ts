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
  NameList,
  ParsedQuery,
  SearchField,
  SearchFieldSlot,
  Snapshot,
} from './types.js';

const JOINER = /\s+(AND\s+NOT|AND|NOT)\s+/;
const LEADING_NOT = /^NOT\s+/;
const DANGLING_JOINER = /(?:^|\s)(AND|NOT)$/;
const LOWER_CASE_JOINER = /\s(and|or|not)\s+([a-z_]+):/;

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
    const parts = readParts(field, body);
    const open = parts.flatMap((part) => (part.checked ? [] : part.values));
    unchecked.push(...open.map((value) => ({ field: field.name, value })));

    const query = `${negated ? 'NOT ' : ''}${field.name}:${parts.map(({ values }) => values.join(',')).join(';')}`;
    clauses.push({
      filter: 'advanced_query',
      text: query,
      applied: `advanced_query "${query}"`,
      ...(open.length > 0 && {
        notice: `${field.name} takes any text here, so ${everyOne.format(open.map((value) => `"${value}"`))} ${open.length === 1 ? 'was' : 'were'} not checked. HPA answers a value it doesn't know with no genes.`,
      }),
    });
  }
  return { clauses, unchecked };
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
  /** False for a part that takes free text. */
  readonly checked: boolean;
  readonly values: string[];
}

/** A value read off the start of a text, with the text's length it took up. */
interface ReadValue {
  readonly length: number;
  readonly slotIndex: number;
  readonly value: string;
}

/**
 * Reads `value,value;value`. HPA's form leaves out a part nobody chose, so a value
 * can belong to a later part than its position says. Blank values and parts are left
 * out here too.
 */
function readParts(field: SearchField, body: string): QueryPart[] {
  let rest = body.replace(/^[\s,;]+|[\s,;]+$/g, '');
  if (rest === '') {
    throw badQuery(`${field.name} in advanced_query has no value.`, { field: field.name });
  }
  const parts: QueryPart[] = [];
  let slotIndex = 0;
  /** The part a comma continues. */
  let current: QueryPart | undefined;
  while (rest !== '') {
    const slots = field.slots.slice(slotIndex, current ? slotIndex + 1 : undefined);
    if (slots.length === 0) {
      throw badQuery(
        `${field.name} takes ${field.slots.length === 1 ? 'one part' : `${field.slots.length} parts (${orderOf(field)})`}, separated by semicolons, and "${rest}" is one too many.`,
        { field: field.name, value: rest },
      );
    }
    const read = readValue(slots, slotIndex, rest);
    if (!read) throw unknownValue(field, slots, rest);

    if (!current) {
      current = { checked: field.slots[read.slotIndex]?.values !== undefined, values: [] };
      parts.push(current);
    }
    current.values.push(read.value);
    slotIndex = read.slotIndex;
    rest = rest.slice(read.length);
    const [separators = ''] = /^[\s,;]+/.exec(rest) ?? [];
    if (separators.includes(';')) {
      current = undefined;
      slotIndex++;
    }
    rest = rest.slice(separators.length);
  }
  return parts;
}

function readValue(
  slots: readonly SearchFieldSlot[],
  firstIndex: number,
  text: string,
): ReadValue | undefined {
  for (const [offset, slot] of slots.entries()) {
    const slotIndex = firstIndex + offset;
    if (!slot.values) {
      const value = upTo(text, /;/);
      return { value: value.trim(), length: value.length, slotIndex };
    }
    const listed = readListed(slot.values, text);
    if (listed) return { ...listed, slotIndex };
  }
  return;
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
  field: SearchField,
  slots: readonly SearchFieldSlot[],
  text: string,
): McpError {
  const value = upTo(text, /[,;]/).trim();
  const [slot] = slots;
  const part = field.slots.length > 1 && slot ? ` (${slot.label})` : '';
  const miss = `"${value}" is not a value of ${field.name}${part}`;
  const holder = field.slots.find(
    ({ values = [] }) => createSearchNameList(values).find(value) !== undefined,
  );
  if (holder) {
    const open = field.slots[0]?.values?.includes('Any') ? ', and Any leaves one open' : '';
    return badQuery(
      `${miss}, but one of its part ${holder.label}. The parts stand in the order ${orderOf(field)}${open}.`,
      { field: field.name, value, nearest: [] },
    );
  }

  const names = createSearchNameList(slots.flatMap(({ values }) => values ?? []));
  const group = classGroupOf(names, value);
  const nearest = group === undefined ? missName(names, value).nearest : [group];
  return badQuery(
    `${miss}.${group === undefined ? suggest(nearest) : ` HPA's class for it is ${group}.`}`,
    { field: field.name, value, nearest },
    nearest,
  );
}

const orderOf = ({ slots }: SearchField): string => slots.map(({ label }) => label).join('; ');

/** The group HPA classes a tissue in, when the list has it: cerebellum is in Brain. */
function classGroupOf(names: NameList, value: string): string | undefined {
  const key = fold(value);
  const groups = Object.values(CLASS_GROUPS).flat();
  const group = groups.find(({ members }) => members.some((member) => fold(member) === key));
  return group && names.find(group.group)?.entry.value;
}

const suggest = (nearest: readonly string[]) =>
  nearest.length > 0 ? ` Did you mean ${oneOf.format(nearest)}?` : '';

const badQuery = (
  message: string,
  data: { field?: string; nearest?: readonly string[]; value?: string } = {},
  literals: readonly string[] = [],
): McpError => validationError(message, { reason: 'bad_query', ...data }, { literals });
