/**
 * @fileoverview Reads the two HPA pages a snapshot is built from: the search form
 * on the home page, and the column list on the data access page.
 * @module services/vocabulary/page-readers
 */

import type { ColumnId, SearchField, SearchFieldSlot } from './types.js';

/**
 * Left out of every snapshot. The five `_ptdb` fields are not supported, and
 * `sort_by` orders HPA's own result page instead of filtering.
 */
const LEFT_OUT: ReadonlySet<string> = new Set([
  'tissue_category_ms_ptdb',
  'tissue_tau_score_ms_ptdb',
  'cancer_de_ms_ptdb',
  'cancer_category_ms_ptdb',
  'cancer_tau_score_ms_ptdb',
  'sort_by',
]);

const FIELD_START = /<div data-id="([a-z\d_]+)" class="field_/g;
/** The form's buttons, right after its last field. */
const FORM_END = 'class="fieldButtons';
const SLOT = /<div class="[^"]*\binline\b[^"]*">\s*([^<]*)<br>\s*<(select|input)\b([^>]*)>/g;
const OPTION = /<option\b([^>]*)>([^<]*)<\/option>/g;
const COLUMN_ROW = /<tr>\s*<td>([^<]*)<\/td>\s*<td>([^<]*)<\/td>\s*<\/tr>/g;
/** Heading of the column list, over the specifiers. */
const COLUMN_LIST_START = '<th>Columns parameter value</th>';

const ENTITIES: ReadonlyMap<string, string> = new Map([
  ['amp', '&'],
  ['lt', '<'],
  ['gt', '>'],
  ['quot', '"'],
  ['apos', "'"],
  ['nbsp', ' '],
]);

/** The text HPA's markup stands for, trimmed. */
const plainText = (markup: string): string =>
  markup
    .replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]{2,6}));/gi, (entity, decimal, hex, name) => {
      if (name) return ENTITIES.get(name.toLowerCase()) ?? entity;
      const code = decimal ? Number(decimal) : Number.parseInt(hex, 16);
      return code <= 0x10ffff ? String.fromCodePoint(code) : entity;
    })
    .trim();

/**
 * The search fields and the values each of their parts lists. A part whose values
 * depend on an earlier choice has none here: the form loads them on demand.
 *
 * @throws {Error} when the page has no search form.
 */
export function readSearchForm(homeHtml: string): Map<string, SearchField> {
  const formEnd = homeHtml.indexOf(FORM_END);
  const form = formEnd === -1 ? homeHtml : homeHtml.slice(0, formEnd);
  const starts = [...form.matchAll(FIELD_START)];
  const fields = new Map<string, SearchField>();
  for (const [index, start] of starts.entries()) {
    const [, name = ''] = start;
    if (LEFT_OUT.has(name)) continue;
    const slots = readSlots(form.slice(start.index, starts[index + 1]?.index));
    if (slots.length === 0) throw new Error(`HPA's search field ${name} has no parts.`);
    fields.set(name, { name, slots });
  }
  if (fields.size === 0) throw new Error("HPA's home page has no search form.");
  return fields;
}

const readSlots = (markup: string): SearchFieldSlot[] =>
  Array.from(
    markup.matchAll(SLOT),
    ({ index, 0: opening, 1: label = '', 2: tag, 3: attrs = '' }) => {
      const multiple = /\bmultiple\b/.test(attrs);
      const start = index + opening.length;
      const values =
        tag === 'select'
          ? readOptions(markup.slice(start, markup.indexOf('</select>', start)))
          : [];
      return { label: plainText(label), multiple, ...(values.length > 0 && { values }) };
    },
  );

/** The values of a list in the form, or of a later part that the form loaded. */
export const readOptions = (markup: string): string[] =>
  Array.from(markup.matchAll(OPTION), ([, attributes = '', label = '']) =>
    plainText(/\bvalue="([^"]*)"/.exec(attributes)?.[1] ?? label),
  ).filter((value) => value !== '');

/**
 * The headers behind each column specifier, in HPA's order. Some headers end in a
 * space, here and in the search API's JSON, and are trimmed.
 *
 * @throws {Error} when the page has no column list.
 */
export function readColumnList(dataAccessHtml: string): Map<ColumnId, string[]> {
  const start = dataAccessHtml.indexOf(COLUMN_LIST_START);
  const columns = new Map<ColumnId, string[]>();
  if (start !== -1) {
    const end = dataAccessHtml.indexOf('</table>', start);
    const table = dataAccessHtml.slice(start, end === -1 ? undefined : end);
    for (const [, header = '', specifier = ''] of table.matchAll(COLUMN_ROW)) {
      const id = plainText(specifier);
      const headers = columns.get(id);
      if (headers) headers.push(plainText(header));
      else columns.set(id, [plainText(header)]);
    }
  }
  if (columns.size === 0) throw new Error("HPA's data access page has no column list.");
  return columns;
}
