/**
 * @fileoverview Tests for the folder of data files: its name, and what is removed from
 * it and what never is.
 * @module tests/services/index/index-folder.test
 */

import { existsSync, mkdirSync, readdirSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { useTestFolder } from '../../helpers/data-files.js';
import { importFresh } from '../../helpers/fake-atlas.js';

const HOUR = 3_600_000;
const UUID = '01234567-89ab-cdef-0123-456789abcdef';

const folder = useTestFolder();
let index: typeof import('@/services/index/index-folder.js');

beforeEach(async () => {
  index = await importFresh(() => import('@/services/index/index-folder.js'));
});

const setAge = (path: string, hours: number): void => {
  const time = new Date(Date.now() - hours * HOUR);
  utimesSync(path, time, time);
};

/** Writes a file into a release's folder, and says how long ago. */
function put(release: string, name: string, hours = 0): void {
  const path = join(folder.path, 'v1', release, name);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, 'x');
  setAge(path, hours);
}

/** What is in a release's folder, or undefined when the folder is gone. */
const list = (release: string): string[] | undefined => {
  const path = join(folder.path, 'v1', release);
  return existsSync(path) ? readdirSync(path).sort() : undefined;
};

const ageFolder = (release: string, hours: number): void =>
  setAge(join(folder.path, 'v1', release), hours);

const EARLIER = '25.1_2026-05-01';
const CURRENT = '26.0_2026-11-11';

describe('the folder of a release', () => {
  it('is named by layout, version, and date', () => {
    expect(index.releaseFolder({ version: '26.0', date: '2026-11-11' })).toBe(
      join(folder.path, 'v1', '26.0_2026-11-11'),
    );
  });

  it('is marked as in use', async () => {
    put(CURRENT, 'cancer_data.db');
    ageFolder(CURRENT, 48);
    await index.markInUse(folder.release);
    expect(Date.now() - statSync(folder.release).mtimeMs).toBeLessThan(HOUR);
  });

  it('may be missing when it is marked', async () => {
    await expect(index.markInUse(join(folder.path, 'none'))).resolves.toBeUndefined();
  });
});

describe('the clean-up', () => {
  beforeEach(() => put(CURRENT, 'cancer_data.db'));

  it('removes the folder of a release nothing used for a day', async () => {
    put(EARLIER, 'cancer_data.db');
    put(EARLIER, 'blood_pea_disease_de.db');
    put(EARLIER, 'snapshot.json.gz');
    put(EARLIER, `rna_tissue_hpa.db.partial-${UUID}`);
    put(EARLIER, `rna_tissue_hpa.db.partial-${UUID}-journal`);
    ageFolder(EARLIER, 25);
    await index.removeLeftovers(folder.release);
    expect(list(EARLIER)).toBeUndefined();
    expect(list(CURRENT)).toEqual(['cancer_data.db']);
  });

  it('keeps one that was used within the day', async () => {
    put(EARLIER, 'cancer_data.db', 500);
    ageFolder(EARLIER, 23);
    await index.removeLeftovers(folder.release);
    expect(list(EARLIER)).toEqual(['cancer_data.db']);
  });

  it('keeps the current one, however old', async () => {
    ageFolder(CURRENT, 2000);
    await index.removeLeftovers(folder.release);
    expect(list(CURRENT)).toEqual(['cancer_data.db']);
  });

  it('removes partial files after an hour, from every release', async () => {
    for (const release of [CURRENT, EARLIER]) {
      put(release, `cancer_cptac.db.partial-${UUID}`, 1.1);
      put(release, `cancer_cptac.db.partial-${UUID}-wal`, 1.1);
      put(release, `cancer_cptac.db.partial-${UUID}-shm`, 1.1);
      put(release, `snapshot.json.gz.partial-${UUID}`, 1.1);
      put(release, `cancer_data.db.partial-${UUID}`, 0.9);
    }
    await index.removeLeftovers(folder.release);
    expect(list(CURRENT)).toEqual(['cancer_data.db', `cancer_data.db.partial-${UUID}`]);
    expect(list(EARLIER)).toEqual([`cancer_data.db.partial-${UUID}`]);
  });

  it('leaves every name it does not know, and the folder with it', async () => {
    const strange = [
      '.DS_Store',
      'cancer_data.db.bak',
      `cancer_data.db.partial-${UUID}.txt`,
      'cancer_data.db.partial-notes',
      'my cancer_data.db',
      'notes.txt',
      'proteinatlas.db',
    ];
    for (const name of strange) put(EARLIER, name, 5000);
    put(EARLIER, 'cancer_data.db');
    ageFolder(EARLIER, 5000);
    await index.removeLeftovers(folder.release);
    expect(list(EARLIER)).toEqual(strange.toSorted());
  });

  it('leaves folders that are not named as a release', async () => {
    const others = [
      'backup',
      '26.0',
      '25.1_2026-05-01 copy',
      '25.1_2026-13-45',
      'x25.1_2026-05-01',
    ];
    for (const name of others) {
      put(name, 'cancer_data.db', 5000);
      ageFolder(name, 5000);
    }
    put('.', EARLIER.replace('25', '24'), 5000);
    await index.removeLeftovers(folder.release);
    for (const name of others) expect(list(name)).toEqual(['cancer_data.db']);
    expect(existsSync(join(folder.path, 'v1', '24.1_2026-05-01'))).toBe(true);
  });

  it('leaves what is beside the folder of its layout', async () => {
    writeFileSync(join(folder.path, 'cancer_data.db'), 'x');
    setAge(join(folder.path, 'cancer_data.db'), 5000);
    await index.removeLeftovers(folder.release);
    expect(existsSync(join(folder.path, 'cancer_data.db'))).toBe(true);
  });
});
