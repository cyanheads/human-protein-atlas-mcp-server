/**
 * @fileoverview Markdown for `content[]`. Text from HPA or the caller is escaped
 * here and nowhere else, so it renders as written and `structuredContent` carries
 * it as published.
 * @module mcp-server/shared/render
 */

import { escapeMarkdownInline, markdownLink } from '@cyanheads/mcp-ts-core/utils';

/** Markdown that is already safe, such as a link. */
export interface Markdown {
  readonly markdown: string;
}

/** A value as the structured result holds it. Undefined is left out. */
export type Renderable =
  boolean | number | string | Markdown | readonly (number | string)[] | undefined;

/** Text as it was written, whatever Markdown it resembles. */
export const text = (value: string): string => escapeMarkdownInline(value);

/** A heading or a table row ends at a line break, so one inside a value becomes a space. */
const withoutBreaks = (value: string): string => value.replace(/\s*[\r\n]+\s*/g, ' ');

export const link = (label: string, url: string): Markdown => ({
  markdown: markdownLink(withoutBreaks(label), url),
});

function render(value: Exclude<Renderable, undefined>): string {
  if (typeof value === 'boolean') return value ? 'yes' : 'no';
  if (typeof value === 'number') return String(value);
  if (typeof value === 'string') return text(value);
  if ('markdown' in value) return value.markdown;
  return text(value.join('; '));
}

const isList = (value: Renderable): value is readonly (number | string)[] => Array.isArray(value);

const isEmpty = (value: Renderable): value is '' | undefined =>
  value === undefined || value === '' || (isList(value) && value.length === 0);

/** A value for a table's cell. A list is joined here, because its items can hold line breaks too. */
const oneLine = (value: Renderable): Renderable => {
  const written = isList(value) ? value.join('; ') : value;
  return typeof written === 'string' ? withoutBreaks(written) : written;
};

/**
 * One line of `**Label:** value` pairs. A pair without a value is left out.
 * Undefined when nothing is left.
 */
export function facts(
  ...pairs: readonly (readonly [label: string, value: Renderable])[]
): string | undefined {
  const written = pairs.flatMap(([label, value]) =>
    isEmpty(value) ? [] : [`**${label}:** ${render(value)}`],
  );
  return written.length > 0 ? written.join(' · ') : undefined;
}

export const heading = (level: 2 | 3 | 4, value: string): string =>
  `${'#'.repeat(level)} ${text(withoutBreaks(value))}`;

/**
 * A table. Columns blank in every row are left out, and so is a table without
 * rows.
 *
 * @param headers The server's own words, not escaped.
 */
export function table(
  headers: readonly string[],
  rows: readonly (readonly Renderable[])[],
): string | undefined {
  if (rows.length === 0) return;
  const shown = headers.flatMap((_, column) =>
    rows.some((row) => !isEmpty(row[column])) ? [column] : [],
  );
  const line = (cells: readonly string[]) => `| ${cells.join(' | ')} |`;
  return [
    line(shown.map((column) => headers[column] ?? '')),
    line(shown.map(() => ':--')),
    ...rows.map((row) =>
      line(
        shown.map((column) => {
          const value = oneLine(row[column]);
          return isEmpty(value) ? '' : render(value);
        }),
      ),
    ),
  ].join('\n');
}

/** A heading with what stands under it. Undefined when that is nothing. */
export const titled = (
  level: 2 | 3 | 4,
  title: string,
  body: string | undefined,
): string | undefined => (body ? `${heading(level, title)}\n\n${body}` : undefined);

/** Joins the parts that exist with blank lines. */
export const sections = (...parts: readonly (string | undefined)[]): string =>
  parts.filter((part) => part !== undefined && part !== '').join('\n\n');
