/**
 * @fileoverview Reads elements, attributes, and text from a gene's XML.
 * @module services/atlas/record-xml
 */

import { XMLParser } from 'fast-xml-parser';
import { upstreamChanged } from './failures.js';

/** Every element is a list, one entry per occurrence. Attributes start with `@`. */
interface ParsedElement {
  readonly [name: string]: readonly ParsedElement[] | string | undefined;
}

const TEXT = '#text';

/** Without a document type, the only entities are XML's own five. */
const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@',
  textNodeName: TEXT,
  // Keeps an ID such as 0012 as it is written.
  parseTagValue: false,
  alwaysCreateTextNode: true,
  isArray: (_name, _path, _isLeaf, isAttribute) => !isAttribute,
});

/** What HPA writes where it has no value. */
const PLACEHOLDERS: ReadonlySet<string> = new Set(['', 'na', 'not set']);

/** An element of a gene record. Everything it reads is trimmed, and undefined where HPA gives no value. */
export class RecordElement {
  readonly #parsed: ParsedElement;
  readonly #texts: TextStore;

  constructor(parsed: ParsedElement, texts: TextStore) {
    this.#parsed = parsed;
    this.#texts = texts;
  }

  /** The elements of one name directly inside this one, in document order. */
  all(name: string): RecordElement[] {
    const found = this.#parsed[name];
    return Array.isArray(found)
      ? found.map((parsed: ParsedElement) => new RecordElement(parsed, this.#texts))
      : [];
  }

  first(name: string): RecordElement | undefined {
    return this.all(name)[0];
  }

  attribute(name: string): string | undefined {
    return this.#textAt(`@${name}`);
  }

  get text(): string | undefined {
    return this.#textAt(TEXT);
  }

  /** The text of the first element of a name directly inside this one. */
  textOf(name: string): string | undefined {
    return this.first(name)?.text;
  }

  #textAt(key: string): string | undefined {
    const value = this.#parsed[key];
    return typeof value === 'string' ? this.#texts.keep(value) : undefined;
  }
}

/**
 * Copies the texts of one document, each distinct one once. The parser returns
 * slices of the document, and a slice keeps all of its megabytes in memory.
 */
class TextStore {
  readonly #copies = new Map<string, string>();

  keep(slice: string): string | undefined {
    const text = slice.trim();
    if (PLACEHOLDERS.has(text.toLowerCase())) return;
    let copy = this.#copies.get(text);
    if (copy === undefined) {
      copy = Buffer.from(text).toString();
      this.#copies.set(text, copy);
    }
    return copy;
  }
}

export const unknownRecordForm = (cause?: unknown) =>
  upstreamChanged('The Human Protein Atlas sent a gene record in an unknown form.', {}, cause);

/**
 * Parses a gene's XML to its `entry` element.
 *
 * @throws {McpError} `upstream_changed` when it isn't a gene record in the known form.
 */
export function openRecord(xml: string): RecordElement {
  if (xml.includes('<!DOCTYPE')) throw unknownRecordForm();
  let parsed: ParsedElement;
  try {
    parsed = parser.parse(xml);
  } catch (error) {
    throw unknownRecordForm(error);
  }
  const entry = new RecordElement(parsed, new TextStore()).first('proteinAtlas')?.first('entry');
  if (!entry) throw unknownRecordForm();
  return entry;
}

/** Reads the number at the start of `7` or `0.0801276µm/px`. */
export function readNumber(text: string | undefined): number | undefined {
  const number = Number.parseFloat(text ?? '');
  return Number.isNaN(number) ? undefined : number;
}

type Given<T> = { [K in keyof T]?: Exclude<T[K], undefined> };

/** The fields that have a value, for the optional parts of a type. */
export const given = <T extends object>(fields: T): Given<T> =>
  Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)) as Given<T>;
