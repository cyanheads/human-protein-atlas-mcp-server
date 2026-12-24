/**
 * @fileoverview The atlas's data files, release 26.0, cut down to a few rows, and
 * databases made of them. A download must have about as many rows as the real file,
 * so a small one is built with a loader that asks for one row, and `useFile` then
 * opens it as a file that was loaded earlier.
 *
 * Human Protein Atlas (v26.proteinatlas.org), CC BY 4.0.
 *
 * @module tests/helpers/data-files
 */

import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, vi } from 'vitest';
import { FILE_LOADERS, type FileLoader } from '@/services/index/file-loaders.js';
import { buildIndexFile, buildInMemory, type Download } from '@/services/index/index-file.js';
import { createReader } from '@/services/index/index-queries.js';
import type { IndexFile, IndexReader } from '@/services/index/types.js';
import { zip } from './zip.js';

/** The release of the snapshot the tests use, as folders are named by it. */
export const RELEASE_FOLDER = '26.0_2026-11-11';

const read = (name: string): string =>
  readFileSync(new URL(`../fixtures/data-files/${name}`, import.meta.url), 'utf8');

/**
 * A file's text. The plasma file is kept as a list of lines, because its rows end in
 * blank cells, which editors take off.
 */
export const dataFile = (file: IndexFile): string =>
  file === 'blood_pea_disease_de'
    ? `${(JSON.parse(read(`${file}.json`)) as string[]).join('\n')}\n`
    : read(`${file}.tsv`);

/** Changes a file cell by cell. The first row is the header. */
export const editCells = (
  tsv: string,
  edit: (cells: string[], row: number) => readonly string[],
): string =>
  `${tsv
    .replace(/\n$/, '')
    .split('\n')
    .map((line, row) => edit(line.split('\t'), row).join('\t'))
    .join('\n')}\n`;

/** The file's own loader, for a file of any length. */
export const smallLoader = (file: IndexFile): FileLoader => ({
  ...FILE_LOADERS[file],
  minimumRows: 1,
});

/** What `buildIndexFile` and `buildInMemory` take for one file. */
export const downloadOf = (
  file: IndexFile,
  tsv: string = dataFile(file),
  options: Partial<Download> = {},
): Download => ({
  archive: zip(tsv),
  identity: { file, release: RELEASE_FOLDER },
  loader: smallLoader(file),
  signal: new AbortController().signal,
  ...options,
});

const open: (() => void)[] = [];

/** Reads a file through a database in memory, which is closed after the test. */
export async function readerOf<K extends IndexFile>(
  file: K,
  tsv?: string,
): Promise<IndexReader<K>> {
  const { handle, meta } = await buildInMemory(downloadOf(file, tsv));
  open.push(() => handle.close());
  return createReader(file, handle, meta);
}

/** Closes what `readerOf` opened. Call it once in a test file that uses it. */
export function closeReadersAfterEach(): void {
  afterEach(() => {
    for (const close of open.splice(0)) close();
  });
}

/** A folder for data files, as `HPA_INDEX_DIR` names it, new for each test. */
export interface TestFolder {
  /** Names in the release's folder, sorted. Empty when there is none. */
  list(folder?: string): string[];
  readonly path: string;
  /** Puts a finished file where `useFile` looks for it. A good one that is there stays, unless `replace`. */
  place(
    file: IndexFile,
    tsv?: string,
    options?: Partial<Download> & { readonly replace?: boolean },
  ): Promise<string>;
  /** Where the files of the tests' release are. */
  readonly release: string;
}

export function useTestFolder(): TestFolder {
  let path = '';
  beforeEach(() => {
    path = mkdtempSync(join(tmpdir(), 'hpa-index-'));
    vi.stubEnv('HPA_INDEX_DIR', path);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(path, { recursive: true, force: true });
  });
  const folder: TestFolder = {
    get path() {
      return path;
    },
    get release() {
      return join(path, 'v1', RELEASE_FOLDER);
    },
    list: (of = folder.release) => (existsSync(of) ? readdirSync(of).sort() : []),
    async place(file, tsv, { replace, ...options } = {}) {
      const target = join(folder.release, `${file}.db`);
      await buildIndexFile(target, downloadOf(file, tsv, options), replace);
      return target;
    },
  };
  return folder;
}

const PAIRS_HEADER = 'ensembl_gene_id_1\tensembl_gene_id_2\tdatasets';

/** The gene of pair number `index` in `manyPairs`, which has four partners. */
export const pairGene = (index: number): string => `ENSG1${String(index).padStart(10, '0')}`;

/** Made-up protein pairs, four to a gene: a download with enough rows to be accepted. */
export function manyPairs(rows = 22_000): string {
  const lines = Array.from(
    { length: rows },
    (_, row) =>
      `${pairGene(Math.floor(row / 4))}\tENSG2${String(row).padStart(10, '0')}\tintact_biogrid`,
  );
  return `${[PAIRS_HEADER, ...lines].join('\n')}\n`;
}
