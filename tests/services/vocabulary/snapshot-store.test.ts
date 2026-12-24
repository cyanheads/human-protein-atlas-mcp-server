/**
 * @fileoverview Tests for which snapshot a server starts with, and for the stored
 * form of one. The files are real, in a folder of the test's own.
 * @module tests/services/vocabulary/snapshot-store.test
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { createMockContext } from '@cyanheads/mcp-ts-core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { decodeSnapshot, encodeSnapshot } from '@/services/vocabulary/snapshot.js';
import type { ReleaseId } from '@/services/vocabulary/types.js';
import { BUNDLED_JSON, BUNDLED_SNAPSHOT } from '../../helpers/bundled-snapshot.js';
import { useTestFolder } from '../../helpers/data-files.js';
import { importFresh } from '../../helpers/fake-atlas.js';
import { SNAPSHOT_JSON } from '../../helpers/fixtures.js';
import { TEST_SNAPSHOT } from '../../helpers/request-scope.js';

const BUNDLED = { version: '26.0', date: '2026-11-11' };
const NEXT = { version: '26.1', date: '2027-05-01' };
const LATER = { version: '27.0', date: '2027-11-01' };

const folder = useTestFolder();
const context = createMockContext();
let store: typeof import('@/services/vocabulary/snapshot-store.js');

beforeEach(async () => {
  store = await importFresh(() => import('@/services/vocabulary/snapshot-store.js'));
});

/** The small snapshot as if it were of another release. */
const storedAs = (
  release: ReleaseId,
  multiplex: ReleaseId = BUNDLED,
  dependentOptionsRelease: ReleaseId = BUNDLED,
): string => {
  const file = JSON.parse(SNAPSHOT_JSON);
  return JSON.stringify({
    ...file,
    release,
    multiplex: { ...file.multiplex, release: multiplex },
    dependentOptionsRelease,
  });
};

/** Puts a file where a saved snapshot of the release belongs. */
function put({ version, date }: ReleaseId, bytes: Uint8Array): void {
  const target = join(folder.path, 'v1', `${version}_${date}`);
  mkdirSync(target, { recursive: true });
  writeFileSync(join(target, 'snapshot.json.gz'), bytes);
}

const opened = async () => {
  const { origin, release } = await store.openSnapshot(context);
  return [release.version, origin];
};

describe('the snapshot a server starts with', () => {
  it('is the bundled one, complete, when nothing was saved', async () => {
    const snapshot = await store.openSnapshot(context);
    expect(snapshot.release).toEqual(BUNDLED);
    expect(snapshot.origin).toBe('bundled');
    expect(snapshot.genes.size).toBe(20_162);
    // The 97 fields of the form without the five that are not supported and the order.
    expect(snapshot.fields.size).toBe(91);
    expect(snapshot.columns.size).toBe(621);
    expect([...snapshot.columns.values()].flat()).toHaveLength(2020);
  });

  it('is a saved one that is newer, and the newest of several', async () => {
    put(NEXT, gzipSync(storedAs(NEXT)));
    expect(await opened()).toEqual(['26.1', 'cached']);
    put(LATER, gzipSync(storedAs(LATER)));
    expect(await opened()).toEqual(['27.0', 'cached']);
  });

  it('is never a saved one that is older, or of the same release', async () => {
    const old = { version: '25.0', date: '2025-06-01' };
    put(old, gzipSync(storedAs(old)));
    put(BUNDLED, gzipSync(storedAs(BUNDLED)));
    expect(await opened()).toEqual(['26.0', 'bundled']);
  });

  it.each([
    ['is cut off', gzipSync(storedAs(LATER)).subarray(0, 4000)],
    ['is empty', new Uint8Array()],
    ['is no archive', Buffer.from('<html></html>')],
    ['holds no snapshot', gzipSync('{}')],
    ['holds half a snapshot', gzipSync(storedAs(LATER).slice(0, 4000))],
    ['has an older format', gzipSync(storedAs(LATER).replace('"format":2', '"format":1'))],
    ['has a newer format', gzipSync(storedAs(LATER).replace('"format":2', '"format":3'))],
    ['is of another release than its folder', gzipSync(storedAs(NEXT))],
    [
      'has multiplex names older than the package',
      gzipSync(storedAs(LATER, { version: '25.0', date: '2025-06-01' })),
    ],
    [
      'has dependent search options older than the package',
      gzipSync(storedAs(LATER, BUNDLED, { version: '25.0', date: '2025-06-01' })),
    ],
    [
      'lacks a value that a filter sends',
      gzipSync(storedAs(LATER).replaceAll('"Secreted to blood"', '"Secreted into blood"')),
    ],
  ])('is the next one when the newest %s', async (_, bytes) => {
    put(LATER, bytes);
    expect(await opened()).toEqual(['26.0', 'bundled']);
    put(NEXT, gzipSync(storedAs(NEXT)));
    expect(await opened()).toEqual(['26.1', 'cached']);
  });

  it('is not disturbed by other folders and files', async () => {
    mkdirSync(join(folder.path, 'v1', '28.0_2028-01-01'), { recursive: true });
    mkdirSync(join(folder.path, 'v1', 'other'));
    writeFileSync(join(folder.path, 'v1', '29.0_2029-01-01'), 'a file, not a folder');
    expect(await opened()).toEqual(['26.0', 'bundled']);
  });
});

describe('saving a snapshot', () => {
  const file = () => join(folder.path, 'v1', '26.1_2027-05-01', 'snapshot.json.gz');

  it('leaves one finished file, which the next start reads', async () => {
    const stored = storedAs(NEXT);
    await store.saveSnapshot(NEXT, stored, context);
    expect(folder.list(join(folder.path, 'v1', '26.1_2027-05-01'))).toEqual(['snapshot.json.gz']);
    expect(gunzipSync(readFileSync(file())).toString('utf8')).toBe(stored);
    expect(await opened()).toEqual(['26.1', 'cached']);
  });

  it('replaces an unreadable file', async () => {
    put(NEXT, Buffer.from('cut off'));
    await store.saveSnapshot(NEXT, storedAs(NEXT), context);
    expect(await opened()).toEqual(['26.1', 'cached']);
  });

  it('is given up without an error where nothing can be written', async () => {
    writeFileSync(join(folder.path, 'v1'), 'a file where the folder belongs');
    await expect(store.saveSnapshot(NEXT, storedAs(NEXT), context)).resolves.toBeUndefined();
    expect(folder.list(folder.path)).toEqual(['v1']);
    expect(await opened()).toEqual(['26.0', 'bundled']);
  });
});

describe('the stored form', () => {
  it('is read back as it was written', async () => {
    expect(encodeSnapshot(BUNDLED_SNAPSHOT)).toBe(BUNDLED_JSON);
    expect(encodeSnapshot(await decodeSnapshot(SNAPSHOT_JSON, 'cached'))).toBe(
      encodeSnapshot(TEST_SNAPSHOT),
    );
  });

  it('is refused in one sentence, not with a line for each fault', async () => {
    const REFUSED = 'The text is not a snapshot in the form this version stores.';
    const file = JSON.parse(SNAPSHOT_JSON);
    for (const change of [
      { format: 1 },
      { format: 3 },
      { release: { version: '26.0/..', date: '2026-11-11' } },
      { release: { version: '26.0', date: '2026-13-41' } },
      { genes: [['ENSG00000163631', 'ALB']] },
      { keywords: {} },
    ]) {
      await expect(
        decodeSnapshot(JSON.stringify({ ...file, ...change }), 'cached'),
      ).rejects.toThrow(REFUSED);
    }
    await expect(decodeSnapshot('{"format":', 'cached')).rejects.toThrow(SyntaxError);
  });

  it('lets other work run while it is read', async () => {
    const turns = vi.fn();
    const reading = decodeSnapshot(BUNDLED_JSON, 'cached');
    let isRead = false;
    reading.then(() => {
      isRead = true;
    });
    while (!isRead) {
      await new Promise((resolve) => setImmediate(resolve));
      turns();
    }
    expect(turns.mock.calls.length).toBeGreaterThanOrEqual(3);
  });
});
