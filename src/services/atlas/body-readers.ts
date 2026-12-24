/**
 * @fileoverview Reads a response body up to a size limit and checks that it is
 * complete and of the type that was asked for, for each kind of request.
 * @module services/atlas/body-readers
 */

import { badBody, NoPicture, upstreamChanged } from './failures.js';
import type { AtlasBodies, RequestKind, SearchJsonRow } from './types.js';

interface ReadBody<K extends RequestKind> {
  readonly body: AtlasBodies[K];
  readonly bytes: number;
}

type BodyReaders = {
  readonly [K in RequestKind]: (response: Response, maxBytes: number) => Promise<ReadBody<K>>;
};

/**
 * Each reader throws a transient error for a body that is cut off or is a web
 * page, so a retry can still get the real one.
 */
export const BODY_READERS: BodyReaders = {
  count: readCount,
  file: readArchive,
  genome: readRows,
  options: readOptionList,
  page: readPage,
  picture: readPicture,
  search: readRows,
  xml: readRecord,
};

// ── Bytes ───────────────────────────────────────────────────────────────

/** Hands over each chunk, and stops the download at the limit. */
async function drain(
  response: Response,
  maxBytes: number,
  take: (chunk: Uint8Array) => void,
): Promise<number> {
  let bytes = 0;
  if (response.body) {
    for await (const chunk of response.body) {
      bytes += chunk.byteLength;
      if (bytes > maxBytes) {
        throw upstreamChanged(
          `The Human Protein Atlas sent more than ${maxBytes / 1_000_000} MB where less was expected.`,
        );
      }
      take(chunk);
    }
  }
  // A compressed body is longer once read than its header says, never shorter.
  const declared = Number(response.headers.get('content-length') ?? 0);
  if (bytes < declared && !response.headers.has('content-encoding')) throw badBody('cut_off');
  return bytes;
}

async function readBytes(response: Response, maxBytes: number): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  const total = await drain(response, maxBytes, (chunk) => chunks.push(chunk));
  const all = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    all.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return all;
}

async function readText(response: Response, maxBytes: number) {
  const decoder = new TextDecoder();
  const parts: string[] = [];
  const bytes = await drain(response, maxBytes, (chunk) =>
    parts.push(decoder.decode(chunk, { stream: true })),
  );
  parts.push(decoder.decode());
  return { text: parts.join(''), bytes };
}

const startsWithBytes = (bytes: Uint8Array, signature: readonly number[]): boolean =>
  signature.every((byte, index) => bytes[index] === byte);

/** Whether text or bytes open like markup, which HPA's own error pages do. */
const looksLikeMarkup = (start: string): boolean => /^\s*</.test(start);

// ── Kinds ───────────────────────────────────────────────────────────────

/**
 * The number is in a header, and HPA labels a valid answer `text/html`, so the
 * header is all that tells a count from a maintenance page.
 */
async function readCount(response: Response): Promise<ReadBody<'count'>> {
  await response.body?.cancel();
  const total = response.headers.get('x-total-results');
  if (total === null || !/^\d+$/.test(total)) throw badBody('web_page');
  return { body: Number(total), bytes: 0 };
}

async function readRows(
  response: Response,
  maxBytes: number,
): Promise<ReadBody<'genome'> & ReadBody<'search'>> {
  const { text, bytes } = await readText(response, maxBytes);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw badBody(looksLikeMarkup(text.slice(0, 100)) ? 'web_page' : 'cut_off');
  }
  if (!isRowList(parsed)) {
    throw upstreamChanged('The Human Protein Atlas sent search results in an unknown form.');
  }
  return { body: parsed, bytes };
}

const isRowList = (value: unknown): value is SearchJsonRow[] =>
  Array.isArray(value) &&
  value.every((row) => typeof row === 'object' && row !== null && !Array.isArray(row));

const RECORD_END = '</proteinAtlas>';

/** Checked here because the parser reads some cut-off documents without an error. */
async function readRecord(response: Response, maxBytes: number): Promise<ReadBody<'xml'>> {
  const { text, bytes } = await readText(response, maxBytes);
  if (text.slice(-200).trimEnd().endsWith(RECORD_END)) return { body: text, bytes };
  throw badBody(text.slice(0, 1000).includes('<proteinAtlas') ? 'cut_off' : 'web_page');
}

/** An empty body is valid: some choices (such as a protein class without subclasses) have no further options. */
async function readOptionList(response: Response, maxBytes: number): Promise<ReadBody<'options'>> {
  const { text, bytes } = await readText(response, maxBytes);
  const list = text.trim();
  if (list === '') return { body: '', bytes };
  if (!list.startsWith('<option')) throw badBody(looksLikeMarkup(list) ? 'web_page' : 'cut_off');
  if (!list.endsWith('</option>')) throw badBody('cut_off');
  return { body: list, bytes };
}

async function readPage(response: Response, maxBytes: number): Promise<ReadBody<'page'>> {
  const { text, bytes } = await readText(response, maxBytes);
  if (!/<\/html>\s*$/i.test(text.slice(-200))) throw badBody('cut_off');
  return { body: text, bytes };
}

const ZIP_START = [0x50, 0x4b, 0x03, 0x04];
const ZIP_END = [0x50, 0x4b, 0x05, 0x06];
/** The end record is 22 bytes, and a comment of up to 65,535 can follow it. */
const ZIP_END_MIN_BYTES = 22;
const ZIP_END_MAX_BYTES = ZIP_END_MIN_BYTES + 65_535;

async function readArchive(response: Response, maxBytes: number): Promise<ReadBody<'file'>> {
  const bytes = await readBytes(response, maxBytes);
  if (!startsWithBytes(bytes, ZIP_START)) {
    throw badBody(looksLikeMarkup(openingText(bytes)) ? 'web_page' : 'cut_off');
  }
  if (!hasZipEnd(bytes)) throw badBody('cut_off');
  return { body: bytes, bytes: bytes.byteLength };
}

function hasZipEnd(bytes: Uint8Array): boolean {
  const lowest = Math.max(0, bytes.byteLength - ZIP_END_MAX_BYTES);
  for (let at = bytes.byteLength - ZIP_END_MIN_BYTES; at >= lowest; at -= 1) {
    if (startsWithBytes(bytes.subarray(at, at + 4), ZIP_END)) return true;
  }
  return false;
}

async function readPicture(response: Response, maxBytes: number): Promise<ReadBody<'picture'>> {
  const bytes = await readBytes(response, maxBytes);
  if (pictureType(bytes)) return { body: bytes, bytes: bytes.byteLength };
  if (bytes.byteLength === 0) throw badBody('cut_off');
  throw looksLikeMarkup(openingText(bytes)) ? badBody('web_page') : new NoPicture('not_an_image');
}

const openingText = (bytes: Uint8Array): string => new TextDecoder().decode(bytes.subarray(0, 100));

/** The type of a picture by its first bytes, whatever its address or headers say. */
export function pictureType(bytes: Uint8Array): 'image/jpeg' | 'image/png' | undefined {
  if (startsWithBytes(bytes, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWithBytes(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  return;
}
