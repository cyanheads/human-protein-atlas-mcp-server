/**
 * @fileoverview Reads the ZIP archives HPA serves: one deflated member each,
 * expanded as a stream and checked against the size and CRC-32 the archive states.
 * @module services/index/zip-reader
 */

import { crc32, createInflateRaw } from 'node:zlib';
import { FileRefused } from './file-refused.js';

/** The one member of an archive, still compressed. */
export interface ZipMember {
  readonly compressed: Uint8Array;
  readonly crc32: number;
  /** Expanded size the archive states, in bytes. */
  readonly expandedBytes: number;
}

const END_SIGNATURE = 0x06054b50;
const DIRECTORY_SIGNATURE = 0x02014b50;
const MEMBER_SIGNATURE = 0x04034b50;

/** Fixed parts of the three records, in bytes. */
const END_BYTES = 22;
const DIRECTORY_BYTES = 46;
const MEMBER_BYTES = 30;

/** A comment after the end record is at most this long. */
const MAX_COMMENT_BYTES = 0xffff;

const DEFLATED = 8;
const ENCRYPTED_FLAG = 1;

/**
 * Finds the archive's only member. Sizes and checksum come from the directory at
 * the end, which every ZIP writer fills in, and which a cut-off file lacks.
 *
 * @throws {FileRefused} when the archive is cut off, or isn't one deflated member.
 */
export function readZipMember(archive: Uint8Array): ZipMember {
  const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength);
  const end = findEndRecord(view);
  if (view.getUint16(end + 10, true) !== 1) throw notOneMember();

  const directory = view.getUint32(end + 16, true);
  if (directory + DIRECTORY_BYTES > end || view.getUint32(directory, true) !== DIRECTORY_SIGNATURE)
    throw damaged();
  if (
    view.getUint16(directory + 10, true) !== DEFLATED ||
    view.getUint16(directory + 8, true) & ENCRYPTED_FLAG
  )
    throw notOneMember();

  const member = view.getUint32(directory + 42, true);
  if (member + MEMBER_BYTES > directory || view.getUint32(member, true) !== MEMBER_SIGNATURE)
    throw damaged();
  const start =
    member +
    MEMBER_BYTES +
    view.getUint16(member + 26, true) + // name
    view.getUint16(member + 28, true); // extra field
  const stop = start + view.getUint32(directory + 20, true);
  if (stop > directory) throw damaged();

  return {
    compressed: archive.subarray(start, stop),
    crc32: view.getUint32(directory + 16, true),
    expandedBytes: view.getUint32(directory + 24, true),
  };
}

function findEndRecord(view: DataView): number {
  const last = view.byteLength - END_BYTES;
  for (let at = last; at >= Math.max(0, last - MAX_COMMENT_BYTES); at--) {
    if (view.getUint32(at, true) === END_SIGNATURE) return at;
  }
  throw damaged();
}

/** Small enough that the event loop gets a turn about every 10 ms while the pieces are loaded. */
const PIECE_BYTES = 256 * 1024;

/**
 * Expands a member piece by piece. The checksum covers the whole member, so use
 * what was read only once the stream has ended without an error.
 *
 * @param maxBytes Largest expanded size accepted.
 * @throws {FileRefused} when the member is over `maxBytes`, damaged, or not of
 *   the size and checksum the archive states.
 */
export async function* expandZipMember(
  member: ZipMember,
  maxBytes: number,
): AsyncGenerator<Uint8Array, void, void> {
  if (member.expandedBytes > maxBytes) throw tooLarge();

  const inflater = createInflateRaw({ chunkSize: PIECE_BYTES });
  let bytes = 0;
  let checksum = 0;
  try {
    inflater.end(member.compressed);
    for await (const chunk of inflater as AsyncIterable<Uint8Array>) {
      bytes += chunk.byteLength;
      // The stated size is within the bound, so stopping here keeps the bound too.
      if (bytes > member.expandedBytes) throw damaged();
      checksum = crc32(chunk, checksum);
      yield chunk;
    }
  } catch (error) {
    throw error instanceof FileRefused ? error : damaged(error);
  } finally {
    inflater.destroy();
  }
  if (bytes !== member.expandedBytes || checksum !== member.crc32) throw damaged();
}

const damaged = (cause?: unknown) =>
  new FileRefused('The archive is cut off or damaged.', { cause });
const notOneMember = () =>
  new FileRefused('The archive does not hold exactly one compressed file, as it did before.');
const tooLarge = () => new FileRefused('The file is larger than this server accepts.');
