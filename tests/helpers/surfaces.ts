/**
 * @fileoverview Reads the values back out of a tool's Markdown and compares them with
 * its structured result, so that neither holds something the other lacks.
 * @module tests/helpers/surfaces
 */

import { expect } from 'vitest';

export interface ToolSurfaces {
  /** `structuredContent`, whole. */
  readonly data: unknown;
  /** The text of `content[]`, whole. */
  readonly text: string;
}

/** A value as the text writes it. */
const written = (value: unknown): string =>
  typeof value === 'boolean' ? (value ? 'yes' : 'no') : String(value);

/** Every string, number, and boolean, with where it stands. */
function leavesOf(value: unknown, path = ''): { path: string; value: string }[] {
  if (value === undefined || value === null) return [];
  if (typeof value !== 'object') return [{ path, value: written(value) }];
  return Object.entries(value).flatMap(([key, member]) =>
    leavesOf(member, path === '' ? key : `${path}.${key}`),
  );
}

const ESCAPED = /\\([!-/:-@[-`{-~])|&#(\d+);|&(lt|gt|amp);/g;
const ENTITIES: Readonly<Record<string, string>> = { lt: '<', gt: '>', amp: '&' };

/** The text a reader sees for inline Markdown. */
export const readInline = (markdown: string): string =>
  markdown.replace(ESCAPED, (_, character, code, entity) =>
    code ? String.fromCodePoint(Number(code)) : (character ?? ENTITIES[entity]),
  );

const LINK = /^\[(.*)\]\(<(.*)>\)$/;
const FACT = /(?:^| · )\*\*[^*]+:\*\* /;

/** What stands in cells and behind labels, and what stands in headings. */
function readText(text: string): { cells: string[]; titles: string[] } {
  const cells: string[] = [];
  const titles: string[] = [];
  const lines = text.replaceAll('\\\n', '&#10;').split('\n');
  for (const [index, line] of lines.entries()) {
    // The headers of a table are the server's own words.
    if (line === '' || line.startsWith('| :--') || lines[index + 1]?.startsWith('| :--')) continue;
    if (line.startsWith('| ')) cells.push(...line.slice(2, -2).split(' | '));
    else if (/^#{2,4} /.test(line)) titles.push(line.replace(/^#+ /, ''));
    else if (FACT.test(line)) cells.push(...line.split(FACT).slice(1));
    else cells.push(line);
  }
  return { cells: cells.filter((cell) => cell !== ''), titles };
}

/** A cell as the values in it: one, a list, a link, or a name with its value and unit. */
function valuesIn(cell: string, known: ReadonlySet<string>): string[] {
  const link = LINK.exec(cell);
  if (link) return link.slice(1).map(readInline);
  const code = /^`([^`]*)`$/.exec(cell)?.[1];
  if (code !== undefined) return [code];
  const value = readInline(cell);
  if (known.has(value)) return [value];
  const items = value.split('; ');
  if (items.length > 1) return items.flatMap((item) => valuesIn(item, known));
  const measured = /^(.+): (\S+) (.+)$/.exec(value)?.slice(1);
  return measured?.every((part) => known.has(part)) ? measured : [value];
}

const countOf = (values: readonly string[]): Map<string, number> => {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return counts;
};

/**
 * Fails when a value of the structured result stands in the text less often than in
 * the result, zeros and `false` included, or when the text has one the result lacks.
 *
 * @param inTextAlone The server's own words for a list that is empty, such as `none`.
 */
export function expectSameSurfaces(
  { data, text }: ToolSurfaces,
  inTextAlone: readonly string[] = [],
): void {
  const leaves = leavesOf(data);
  const known = new Set(leaves.map(({ value }) => value));
  const { cells, titles } = readText(text);
  const shown = cells.flatMap((cell) => valuesIn(cell, known));

  const left = countOf([...shown, ...titles.map(readInline)]);
  const onlyInData = leaves.filter(({ value }) => {
    const count = left.get(value) ?? 0;
    left.set(value, count - 1);
    return count <= 0;
  });
  const onlyInText = shown.filter((value) => !known.has(value) && !inTextAlone.includes(value));
  expect({ onlyInData, onlyInText }).toEqual({ onlyInData: [], onlyInText: [] });
}
