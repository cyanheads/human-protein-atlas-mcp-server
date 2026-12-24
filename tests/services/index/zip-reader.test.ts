/**
 * @fileoverview Tests for reading an archive: what is accepted, and what each fault
 * is refused with.
 * @module tests/services/index/zip-reader.test
 */

import { describe, expect, it } from 'vitest';
import { FileRefused } from '@/services/index/file-refused.js';
import { expandZipMember, readZipMember } from '@/services/index/zip-reader.js';
import { zip, zipAll } from '../../helpers/zip.js';

/** Hard to compress, so that it takes up room in the archive, and 1,000,000 bytes long. */
const LONG_TEXT = Array.from({ length: 100_000 }, (_, n) =>
  String((n * 7_919_993) % 999_999_937).padStart(9, '0'),
)
  .join('\n')
  .concat('\n');

const MUCH = 10_000_000;

async function expand(archive: Uint8Array, maxBytes = MUCH): Promise<Buffer> {
  const pieces: Uint8Array[] = [];
  for await (const piece of expandZipMember(readZipMember(archive), maxBytes)) pieces.push(piece);
  return Buffer.concat(pieces);
}

const refusal = async (archive: Uint8Array, maxBytes?: number): Promise<string> => {
  const error = await expand(archive, maxBytes).then(
    () => undefined,
    (reason: unknown) => reason,
  );
  if (!(error instanceof FileRefused)) throw new Error('Not refused.', { cause: error });
  return error.message;
};

const DAMAGED = 'The archive is cut off or damaged.';
const NOT_ONE = 'The archive does not hold exactly one compressed file, as it did before.';

describe('a good archive', () => {
  it.each([
    ['of a short file', 'Gene\tTissue\n'],
    ['of a file longer than one piece', LONG_TEXT],
    ['of an empty file', ''],
  ])('%s gives back the file', async (_what, text) => {
    expect((await expand(zip(text))).toString()).toBe(text);
  });

  it('comes in pieces, so that others get a turn', async () => {
    const sizes: number[] = [];
    for await (const piece of expandZipMember(readZipMember(zip(LONG_TEXT)), MUCH)) {
      sizes.push(piece.byteLength);
    }
    expect(sizes.length).toBeGreaterThan(2);
    expect(Math.max(...sizes)).toBeLessThanOrEqual(262_144);
  });

  it('may end in a comment', async () => {
    const archive = zip('Gene\n', { comment: 'made by a robot' });
    expect((await expand(archive)).toString()).toBe('Gene\n');
  });

  it('may sit inside a larger buffer', async () => {
    const archive = zip('Gene\n');
    const buffer = new Uint8Array(archive.length + 200).fill(0xff);
    buffer.set(archive, 77);
    expect((await expand(buffer.subarray(77, 77 + archive.length))).toString()).toBe('Gene\n');
  });

  it('may be just as large as is accepted', async () => {
    expect(await expand(zip(LONG_TEXT), 1_000_000)).toHaveLength(1_000_000);
  });
});

describe('an archive with a fault is refused', () => {
  const good = zip(LONG_TEXT);

  it.each([
    ['cut off in the middle', good.subarray(0, good.length / 2)],
    ['without its last byte', good.subarray(0, -1)],
    ['without its first bytes', good.subarray(10)],
    ['that is empty', new Uint8Array()],
    ['that is a web page', new TextEncoder().encode('<!DOCTYPE html>'.repeat(20))],
  ])('%s', async (_what, archive) => {
    expect(await refusal(archive)).toBe(DAMAGED);
  });

  it('with a byte changed in the data', async () => {
    const archive = good.slice();
    const middle = Math.floor(archive.length / 2);
    archive.set([(archive[middle] ?? 0) ^ 0xff], middle);
    expect(await refusal(archive)).toBe(DAMAGED);
  });

  it('that states another checksum', async () => {
    expect(await refusal(zip(LONG_TEXT, { crc32: 0x12345678 }))).toBe(DAMAGED);
  });

  it.each([
    ['smaller', 999_999],
    ['larger', 1_000_001],
  ])('that states a %s size', async (_what, statedBytes) => {
    expect(await refusal(zip(LONG_TEXT, { statedBytes }))).toBe(DAMAGED);
  });

  it('that states a small size and expands past it, before all of it is read', async () => {
    const pieces: Uint8Array[] = [];
    const archive = zip(LONG_TEXT, { statedBytes: 10 });
    const reading = async () => {
      for await (const piece of expandZipMember(readZipMember(archive), 100)) pieces.push(piece);
    };
    await expect(reading()).rejects.toThrow(DAMAGED);
    expect(pieces).toEqual([]);
  });

  it('with two members', async () => {
    expect(await refusal(zipAll({ 'a.tsv': 'Gene\n', 'b.tsv': 'Gene\n' }))).toBe(NOT_ONE);
  });

  it('with none', async () => {
    expect(await refusal(zipAll({}))).toBe(NOT_ONE);
  });

  it('with a member that is stored and not deflated', async () => {
    expect(await refusal(zip('Gene\n', { stored: true }))).toBe(NOT_ONE);
  });

  it('with an encrypted member', async () => {
    expect(await refusal(zip('Gene\n', { encrypted: true }))).toBe(NOT_ONE);
  });

  it('that is larger than is accepted', async () => {
    expect(await refusal(zip(LONG_TEXT), 999_999)).toBe(
      'The file is larger than this server accepts.',
    );
  });
});
