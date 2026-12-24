/**
 * @fileoverview Tests for a finished file: that it appears whole or not at all, opens
 * in any process, and is removed when it can't be used.
 * @module tests/services/index/index-file.test
 */

import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  readFileSync,
  statSync,
  truncateSync,
  writeFileSync,
} from 'node:fs';
import { delimiter, join } from 'node:path';
import { openSqliteHandle } from '@cyanheads/mcp-ts-core/mirror';
import { describe, expect, it } from 'vitest';
import { buildIndexFile, type OpenFile, openIndexFile } from '@/services/index/index-file.js';
import { createReader } from '@/services/index/index-queries.js';
import { dataFile, downloadOf, RELEASE_FOLDER, useTestFolder } from '../../helpers/data-files.js';

const EGFR = 'ENSG00000146648';
const FILE = 'interaction_consensus';
const IDENTITY = { file: FILE, release: RELEASE_FOLDER } as const;

const folder = useTestFolder();

/** Opens a file that has to be there, reads from it, and closes it. */
async function read<T>(path: string, use: (file: OpenFile) => T): Promise<T> {
  const file = await openIndexFile(path, IDENTITY);
  if (!file) throw new Error('The file did not open.');
  try {
    return use(file);
  } finally {
    file.handle.close();
  }
}

const partnersIn = (path: string): Promise<string[]> =>
  read(path, ({ handle, meta }) =>
    createReader(FILE, handle, meta)
      .partners(EGFR)
      .map(({ ensemblId }) => ensemblId),
  );

const PARTNERS = ['ENSG00000000938', 'ENSG00000071537'];

/** A second version of the file, without EGFR's first partner. */
const SHORTER = dataFile(FILE)
  .split('\n')
  .filter((line) => !line.startsWith(`${EGFR}\tENSG00000000938`))
  .join('\n');

describe('building a file', () => {
  it('leaves the file alone in its folder', async () => {
    const path = await folder.place(FILE);
    expect(folder.list()).toEqual(['interaction_consensus.db']);
    await expect(partnersIn(path)).resolves.toEqual(PARTNERS);
  });

  it('leaves nothing when the download is refused', async () => {
    const cutOff = downloadOf(FILE).archive.subarray(0, 100);
    await expect(folder.place(FILE, undefined, { archive: cutOff })).rejects.toThrow(
      'The archive is cut off or damaged.',
    );
    expect(folder.list()).toEqual([]);
  });

  it('leaves nothing when it is stopped halfway', async () => {
    const stop = new AbortController();
    const during: string[][] = [];
    const building = folder.place(FILE, undefined, {
      signal: stop.signal,
      onProgress() {
        during.push(folder.list());
        stop.abort(new Error('Stopped.'));
      },
    });
    await expect(building).rejects.toThrow('Stopped.');
    expect(during[0]?.[0]).toMatch(/^interaction_consensus\.db\.partial-[0-9a-f-]{36}$/);
    expect(folder.list()).toEqual([]);
  });

  it('keeps the earlier file when the new download is refused', async () => {
    const path = await folder.place(FILE);
    await expect(folder.place(FILE, 'not a table')).rejects.toThrow('no longer has the columns');
    await expect(partnersIn(path)).resolves.toEqual(PARTNERS);
  });

  it('leaves a good file that is there already to whoever reads it', async () => {
    const path = await folder.place(FILE);
    const earlier = await openIndexFile(path, IDENTITY);
    if (!earlier) throw new Error('The file did not open.');
    const reader = createReader(FILE, earlier.handle, earlier.meta);

    await folder.place(FILE, SHORTER);
    expect(reader.partners(EGFR)).toHaveLength(2);
    earlier.handle.close();
    await expect(partnersIn(path)).resolves.toEqual(PARTNERS);
    expect(folder.list()).toEqual(['interaction_consensus.db']);
  });

  it('replaces even a good file when told to', async () => {
    const path = await folder.place(FILE);
    await folder.place(FILE, SHORTER, { replace: true });
    await expect(partnersIn(path)).resolves.toEqual(['ENSG00000071537']);
  });

  it('replaces a file that cannot be used', async () => {
    const path = await folder.place(FILE);
    writeFileSync(path, 'not a database');
    await folder.place(FILE, SHORTER);
    await expect(partnersIn(path)).resolves.toEqual(['ENSG00000071537']);
  });

  it('can happen twice at once', async () => {
    const [path] = await Promise.all([folder.place(FILE), folder.place(FILE)]);
    expect(folder.list()).toEqual(['interaction_consensus.db']);
    await expect(partnersIn(path)).resolves.toEqual(PARTNERS);
  });
});

describe('a finished file', () => {
  it('answers a search the way it did in memory', async () => {
    const file = 'blood_pea_disease_de';
    const path = await folder.place(file);
    const opened = await openIndexFile(path, { file, release: RELEASE_FOLDER });
    if (!opened) throw new Error('The file did not open.');
    const { rows, total } = createReader(file, opened.handle, opened.meta).search({
      disease: 'Vasculitis',
      control: 'all_other',
      platform: 'somascan',
      direction: 'any',
      maxAdjustedP: 1,
      limit: 3,
      offset: 4,
    });
    opened.handle.close();
    expect(total).toBe(10);
    expect(rows.map(({ assayId }) => assayId)).toEqual([
      'seq.27201.39',
      'seq.27211.20',
      'seq.20126.19',
    ]);
  });

  it('tells a gene it lacks from one without a value', async () => {
    const file = 'rna_tissue_gtex';
    const blank = dataFile(file).replaceAll(/\t[\d.]+$/gm, '\t');
    const opened = await openIndexFile(await folder.place(file, blank), {
      file,
      release: RELEASE_FOLDER,
    });
    if (!opened) throw new Error('The file did not open.');
    const reader = createReader(file, opened.handle, opened.meta);
    expect(reader.values('ENSG00000164756')).toEqual(new Map());
    expect(reader.values('ENSG00000999999')).toBeUndefined();
    opened.handle.close();
  });

  it('opens in a folder that is only for reading, and adds nothing to it', async () => {
    const path = await folder.place(FILE);
    chmodSync(folder.release, 0o555);
    try {
      await expect(partnersIn(path)).resolves.toEqual(PARTNERS);
      expect(folder.list()).toEqual(['interaction_consensus.db']);
    } finally {
      chmodSync(folder.release, 0o755);
    }
  });

  it.each([
    ['bun', "const { Database } = require('bun:sqlite')"],
    ['node', "const Database = require('better-sqlite3')"],
  ])('opens in another process on %s, with its driver', async (runtime, driver) => {
    const path = await folder.place(FILE);
    const script = `${driver}; const db = new Database(process.argv.at(-1), { readonly: true }); const rows = db.prepare('SELECT b FROM pair WHERE a = ? ORDER BY b').all('${EGFR}'); console.log(process.versions.bun ? 'bun' : 'node', JSON.stringify(rows.map(({ b }) => b)));`;
    // Scripts that Bun runs find Bun under the name of Node first.
    const PATH = process.env.PATH?.split(delimiter)
      .filter((entry) => !entry.includes('bun-node'))
      .join(delimiter);
    chmodSync(folder.release, 0o555);
    try {
      const printed = execFileSync(runtime, ['-e', script, path], {
        encoding: 'utf8',
        env: { ...process.env, PATH },
      });
      expect(printed.trim()).toBe(`${runtime} ${JSON.stringify(PARTNERS)}`);
      expect(folder.list()).toEqual(['interaction_consensus.db']);
    } finally {
      chmodSync(folder.release, 0o755);
    }
  });

  it('is of the file and release it was built for', async () => {
    const path = await folder.place(FILE);
    await expect(read(path, ({ meta }) => meta)).resolves.toEqual({
      layout: '1',
      file: 'interaction_consensus',
      release: '26.0_2026-11-11',
      rows: 3,
    });
  });
});

describe('a file that cannot be used', () => {
  it('is undefined when there is none', async () => {
    await expect(openIndexFile(join(folder.path, 'none.db'), IDENTITY)).resolves.toBeUndefined();
  });

  /** Changes what a finished file says about itself. */
  const rewrite = async (path: string, sql: string) => {
    const db = await openSqliteHandle(path);
    db.exec(sql);
    db.exec('PRAGMA journal_mode = DELETE');
    db.close();
  };

  it.each<[what: string, harm: (path: string) => void | Promise<void>]>([
    ['text instead of a database', (path) => writeFileSync(path, 'not a database'.repeat(500))],
    ['empty', (path) => writeFileSync(path, '')],
    ['cut off', (path) => truncateSync(path, statSync(path).size / 2)],
    ['without its description', (path) => rewrite(path, 'DROP TABLE meta')],
    ['without part of it', (path) => rewrite(path, "DELETE FROM meta WHERE key = 'rows'")],
    [
      'with a part that is not JSON',
      (path) => rewrite(path, "INSERT INTO meta VALUES ('names', '[oops')"),
    ],
    [
      'of another layout',
      (path) => rewrite(path, "UPDATE meta SET value = '0' WHERE key = 'layout'"),
    ],
    [
      'of another release',
      (path) =>
        buildIndexFile(
          path,
          downloadOf(FILE, undefined, { identity: { file: FILE, release: '25.1_2026-05-01' } }),
          true,
        ),
    ],
    ['of another data file', (path) => buildIndexFile(path, downloadOf('cancer_data'), true)],
  ])('is removed when it is %s', async (_what, harm) => {
    const path = await folder.place(FILE);
    await harm(path);
    await expect(openIndexFile(path, IDENTITY)).resolves.toBeUndefined();
    expect(existsSync(path)).toBe(false);
  });

  it('stays when it only cannot be read now', async () => {
    const path = await folder.place(FILE);
    const bytes = readFileSync(path);
    chmodSync(path, 0o000);
    await expect(openIndexFile(path, IDENTITY)).resolves.toBeUndefined();
    chmodSync(path, 0o644);
    expect(readFileSync(path).equals(bytes)).toBe(true);
  });

  it('is undefined even when it cannot be removed', async () => {
    const path = await folder.place(FILE);
    writeFileSync(path, 'not a database'.repeat(500));
    chmodSync(folder.release, 0o555);
    try {
      await expect(openIndexFile(path, IDENTITY)).resolves.toBeUndefined();
      expect(existsSync(path)).toBe(true);
    } finally {
      chmodSync(folder.release, 0o755);
    }
  });
});
