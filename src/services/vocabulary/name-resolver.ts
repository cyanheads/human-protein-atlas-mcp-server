/**
 * @fileoverview Matches a caller's tissue, cell type, disease, or other name to HPA's spelling.
 * @module services/vocabulary/name-resolver
 */

import { type McpError, validationError } from '@cyanheads/mcp-ts-core/errors';
import { oneOf } from '@/utils/word-lists.js';
import { editDistance } from './edit-distance.js';
import { fold, foldWords } from './fold.js';
import { findHint } from './name-aliases.js';
import type { NameEntry, NameHit, NameList, NameMatch, NameMiss, ReferenceTopic } from './types.js';

const MAX_NEAREST = 5;

/** Marks a folded form that two names share, which only an exact spelling can tell apart. */
const SHARED = Symbol('shared');

/** `Alzheimer's` as `Alzheimer`: HPA writes some eponyms one way and some the other. */
export const withoutPossessive = (text: string) => text.replace(/['’ʼ]s(?![\p{L}\p{N}])/gu, '');

/** The folded text, with a trailing `s` tried both ways, then the same without a possessive. */
function foldedForms(text: string): string[] {
  const forms = [text, withoutPossessive(text)].map(fold).filter((form) => form !== '');
  return [
    ...new Set(
      forms.flatMap((form) => [form, form.endsWith('s') ? form.slice(0, -1) : `${form}s`]),
    ),
  ];
}

/**
 * Indexes names by their folded form. Aliases are part of the entries.
 *
 * @param holds What the list holds, for the message about a name it lacks.
 */
export function createNameList(
  topic: ReferenceTopic,
  entries: readonly NameEntry[],
  holds?: string,
): NameList {
  const exact = new Map<string, NameEntry>();
  const folded = new Map<string, NameEntry | typeof SHARED>();
  const aliases = new Map<string, NameEntry>();
  for (const entry of entries) {
    exact.set(entry.value, entry);
    const form = fold(entry.value);
    folded.set(form, folded.has(form) ? SHARED : entry);
  }
  for (const entry of entries) {
    const candidates = [
      withoutPossessive(entry.value),
      ...(entry.aliases ?? []).flatMap((alias) => [alias, withoutPossessive(alias)]),
    ];
    for (const alias of candidates) {
      const form = fold(alias);
      if (!folded.has(form)) aliases.set(form, entry);
    }
  }

  return {
    topic,
    entries,
    ...(holds !== undefined && { holds }),
    find(value) {
      const text = value.trim();
      const spelled = exact.get(text);
      if (spelled) return { entry: spelled, how: 'exact' };

      const forms = foldedForms(text);
      for (const form of forms) {
        const entry = folded.get(form);
        if (entry === SHARED) return;
        if (entry) return { entry, how: 'folded' };
      }
      for (const form of forms) {
        const entry = aliases.get(form);
        if (entry) return { entry, how: 'alias' };
      }
      return;
    },
  };
}

export function resolveName(names: NameList, value: string): NameMatch {
  const found = names.find(value);
  return found ? { kind: 'hit', ...found } : missName(names, value);
}

/** What to say about a name the list lacks. */
export function missName(names: NameList, value: string): NameMiss {
  const hint = findHint(names, value);
  return {
    kind: 'miss',
    value,
    topic: names.topic,
    nearest: hint?.nearest ?? nearestNames(names.entries, value),
    ...(hint && { note: hint.note }),
    ...(names.holds !== undefined && { holds: names.holds }),
  };
}

/**
 * The names most like a text: the same letters, then a shared word, the rarer the
 * word the better, then the fewest edits.
 */
function nearestNames(entries: readonly NameEntry[], value: string): string[] {
  const key = fold(value);
  if (key === '') return [];
  const asked = new Set(foldWords(value));
  const maxEdits = Math.max(2, Math.ceil(key.length * 0.4));

  const words = entries.map((entry) => new Set(foldWords(entry.value)));
  const uses = new Map<string, number>();
  for (const word of asked) uses.set(word, words.filter((has) => has.has(word)).length);
  /** A word such as "cells", which a quarter of the names have, says nothing about any of them. */
  const weigh = (word: string) => {
    const count = uses.get(word) ?? 0;
    return count > 0 && count * 4 <= entries.length ? 1 / count : 0;
  };

  return entries
    .map((entry, index) => ({
      value: entry.value,
      shared: [...asked].reduce(
        (sum, word) => sum + (words[index]?.has(word) ? weigh(word) : 0),
        0,
      ),
      edits: editDistance(key, fold(entry.value), maxEdits) ?? Number.POSITIVE_INFINITY,
    }))
    .filter(({ shared, edits }) => shared > 0 || Number.isFinite(edits))
    .sort(
      (a, b) =>
        Number(b.edits === 0) - Number(a.edits === 0) || b.shared - a.shared || compare(a, b),
    )
    .slice(0, MAX_NEAREST)
    .map((candidate) => candidate.value);
}

/** Two infinite distances have no difference to subtract. */
const compare = (a: { edits: number }, b: { edits: number }) =>
  a.edits === b.edits ? 0 : a.edits - b.edits;

/**
 * The match for a name that has to exist.
 *
 * @param field The input it came from, for the error.
 * @throws {McpError} `unknown_name`, with the nearest accepted values.
 */
export function requireName(names: NameList, value: string, field: string): NameHit {
  const match = resolveName(names, value);
  if (match.kind === 'miss') throw unknownName(field, match);
  return match;
}

/** @param elsewhere Another source that has the name, as a sentence. */
export function unknownName(field: string, miss: NameMiss, elsewhere?: string): McpError {
  const { value, topic, nearest, note, holds } = miss;
  const message = [
    `"${value}" is not ${holds ? `one of the ${holds}` : 'a name HPA uses here'}.`,
    note ?? (nearest.length > 0 ? `Did you mean ${oneOf.format(nearest)}?` : undefined),
    elsewhere,
    `hpa_list_reference lists the accepted names under topic ${topic}.`,
  ]
    .filter((sentence) => sentence !== undefined)
    .join(' ');
  return validationError(
    message,
    { reason: 'unknown_name', field, value, topic, nearest },
    { literals: nearest },
  );
}
