/**
 * @fileoverview Writes ZIP archives the way the atlas's do, and ones with a fault.
 * @module tests/helpers/zip
 */

import { crc32, deflateRawSync } from 'node:zlib';

/** What to write differently from a good archive. */
export interface ZipFaults {
  readonly comment?: string;
  /** The checksum to state. */
  readonly crc32?: number;
  readonly encrypted?: boolean;
  /** The expanded size to state. */
  readonly statedBytes?: number;
  /** Kept as it is instead of deflated. */
  readonly stored?: boolean;
}

/** An extra field that means nothing: its ID, its length, and that many bytes. */
const extraField = (length: number): Buffer =>
  Buffer.from([0xfe, 0xca, length, 0, ...Buffer.alloc(length)]);

/** As in the atlas's archives, the one beside the data is longer than the one in the directory. */
const MEMBER_EXTRA = extraField(24);
const DIRECTORY_EXTRA = extraField(20);

/** An archive of one text file. */
export const zip = (text: string, faults: ZipFaults = {}): Uint8Array<ArrayBuffer> =>
  zipAll({ 'data.tsv': text }, faults);

/** An archive of several text files, by name. */
export function zipAll(
  files: Readonly<Record<string, string>>,
  faults: ZipFaults = {},
): Uint8Array<ArrayBuffer> {
  const members: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const [fileName, text] of Object.entries(files)) {
    const name = Buffer.from(fileName);
    const expanded = Buffer.from(text);
    const data = faults.stored ? expanded : deflateRawSync(expanded);
    const shared = Buffer.alloc(24);
    shared.writeUInt16LE(20, 0); // version needed
    shared.writeUInt16LE(faults.encrypted ? 1 : 0, 2);
    shared.writeUInt16LE(faults.stored ? 0 : 8, 4);
    shared.writeUInt32LE(faults.crc32 ?? crc32(expanded), 10);
    shared.writeUInt32LE(data.length, 14);
    shared.writeUInt32LE(faults.statedBytes ?? expanded.length, 18);
    shared.writeUInt16LE(name.length, 22);

    const lengths = Buffer.alloc(18);
    lengths.writeUInt16LE(DIRECTORY_EXTRA.length, 0);
    lengths.writeUInt32LE(offset, 12);
    // A directory record also names the version that wrote it, before what both records share.
    directory.push(
      signature(0x02014b50),
      Buffer.from([0x1e, 0x03]),
      shared,
      lengths.subarray(0, 16),
      name,
      DIRECTORY_EXTRA,
    );

    const extraLength = Buffer.alloc(2);
    extraLength.writeUInt16LE(MEMBER_EXTRA.length);
    const member = [signature(0x04034b50), shared, extraLength, name, MEMBER_EXTRA, data];
    members.push(...member);
    offset += member.reduce((sum, part) => sum + part.length, 0);
  }

  const comment = Buffer.from(faults.comment ?? '');
  const count = Object.keys(files).length;
  const end = Buffer.alloc(18);
  end.writeUInt16LE(count, 4);
  end.writeUInt16LE(count, 6);
  end.writeUInt32LE(
    directory.reduce((sum, part) => sum + part.length, 0),
    8,
  );
  end.writeUInt32LE(offset, 12);
  end.writeUInt16LE(comment.length, 16);
  return new Uint8Array(
    Buffer.concat([...members, ...directory, signature(0x06054b50), end, comment]),
  );
}

function signature(value: number): Buffer {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32LE(value);
  return bytes;
}
