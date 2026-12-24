/**
 * @fileoverview Tests for the script that writes the snapshot in the package. It runs
 * as it does from the command line, with faked downloads, and what it writes is kept
 * in memory, so the files of the repository stay as they are.
 * @module tests/scripts/build-snapshot.test
 */

import { gunzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { decodeSnapshot } from '@/services/vocabulary/snapshot.js';
import type { SearchField, Snapshot } from '@/services/vocabulary/types.js';
import { flush, until } from '../helpers/clock.js';
import { fails, importFresh, sends, useFakeAtlas } from '../helpers/fake-atlas.js';
import {
  DATA_ACCESS_URL,
  dataAccessPage,
  GENE_TABLE_URL,
  geneTableArchive,
  HOME_URL,
  homePage,
} from '../helpers/release-pages.js';
import { TEST_SNAPSHOT } from '../helpers/request-scope.js';

/** What was written, by the path within the repository. */
const written = vi.hoisted(() => new Map<string, Uint8Array | string>());

vi.mock('node:fs/promises', async (importOriginal) => ({
  ...(await importOriginal<typeof import('node:fs/promises')>()),
  mkdir: async () => undefined,
  writeFile: async (file: URL, data: Uint8Array | string) => {
    written.set(file.pathname.split('/').slice(-2).join('/'), data);
  },
}));

const RELEASE = { version: '26.0', date: '2026-11-11' };
const OPTIONS_URL = 'https://www.proteinatlas.org/search_ajax.php?field=multiplex_tissue&input=';

const atlas = useFakeAtlas();
let printed: string[] = [];

beforeEach(() => {
  written.clear();
  printed = [];
  vi.spyOn(console, 'log').mockImplementation((line: string) => void printed.push(line));
  serve({});
  atlas
    .on(`${OPTIONS_URL}multiplex_panel&term=Kidney`, sends(options('Any', 'Kidney')))
    .on(
      `${OPTIONS_URL}multiplex_panel&term=Ciliated%20cells`,
      sends(options('Any', 'Bronchus', 'Fallopian tube')),
    )
    .on(cellTypesUrl('Kidney', 'Kidney'), sends(options('Any', 'Podocytes', 'Endothelia')))
    .on(cellTypesUrl('Bronchus', 'Ciliated%20cells'), sends(options('Any', 'Cytoplasm')))
    .on(
      cellTypesUrl('Fallopian%20tube', 'Ciliated%20cells'),
      sends(options('Any', 'Cilia rootlet', 'Cytoplasm')),
    );
});

afterEach(() => {
  vi.restoreAllMocks();
});

const options = (...names: string[]) => names.map((name) => `<option>${name}</option>`).join('');

const cellTypesUrl = (tissue: string, panel: string) =>
  `${OPTIONS_URL}multiplex_tissue_select&term=${tissue}&parentField=multiplex_panel&parentValue=${panel}`;

const PANELS: SearchField = {
  name: 'multiplex_tissue',
  slots: [
    { label: 'Antibody panel', multiple: false, values: ['Any', 'Ciliated cells', 'Kidney'] },
    { label: 'Tissue', multiple: false },
    { label: 'Main location', multiple: true },
  ],
};

const cohortColumn = (cancer: string) =>
  [
    `prognostic_${cancer.replaceAll(' ', '_')}_(validation)`,
    [`Cancer prognostics - ${cancer} (validation)`],
  ] as const;

/** The small snapshot's columns, with all ten cancers that have a validation cohort. */
const COLUMNS: Snapshot['columns'] = new Map([
  ...TEST_SNAPSHOT.columns,
  ...[
    'Breast Invasive Carcinoma',
    'Colon Adenocarcinoma',
    'Glioblastoma Multiforme',
    'Kidney Renal Clear Cell Carcinoma',
    'Liver Hepatocellular Carcinoma',
    'Lung Adenocarcinoma',
    'Lung Squamous Cell Carcinoma',
    'Ovary Serous Cystadenocarcinoma',
    'Pancreatic Adenocarcinoma',
    'Rectum Adenocarcinoma',
  ].map(cohortColumn),
]);

const serve = ({
  columns = COLUMNS,
  fields = [...TEST_SNAPSHOT.fields.values(), PANELS],
}: {
  columns?: Snapshot['columns'];
  fields?: readonly SearchField[];
}) =>
  atlas
    .on(HOME_URL, sends(homePage(RELEASE, fields)))
    .on(DATA_ACCESS_URL, sends(dataAccessPage(columns)))
    .on(GENE_TABLE_URL, sends(geneTableArchive()));

/** Runs the script to its end. The clock stands still while the archive is unpacked. */
async function run(): Promise<void> {
  let isDone = false;
  const end = () => {
    isDone = true;
  };
  const work = importFresh(() => import('../../scripts/build-snapshot.js'));
  work.then(end, end);
  await until(() => isDone || atlas.requests.length > 0);
  for (await flush(); !isDone; await flush()) {
    if (vi.getTimerCount() > 1) await vi.advanceTimersToNextTimerAsync();
    else await until(() => isDone || vi.getTimerCount() > 1);
  }
  await work;
}

const archiveWritten = (): Uint8Array => {
  const bytes = written.get('assets/snapshot.json.gz');
  if (!(bytes instanceof Uint8Array)) throw new Error('No snapshot was written.');
  return bytes;
};

describe('the build script', () => {
  it('writes the snapshot of the release that HPA serves, and its credits', async () => {
    await run();
    expect([...written.keys()]).toEqual(['assets/snapshot.json.gz', 'assets/NOTICE.md']);

    const text = gunzipSync(archiveWritten()).toString('utf8');
    const { genes, multiplexRelease, multiplexTissues, release } = await decodeSnapshot(
      text,
      'bundled',
    );
    expect(release).toEqual(RELEASE);
    expect(multiplexRelease).toEqual(RELEASE);
    expect([...genes.values()].map(({ symbol }) => symbol)).toContain('SLC30A8');
    expect(multiplexTissues).toEqual([
      { panel: 'Ciliated cells', tissue: 'Bronchus', cellTypes: ['Cytoplasm'] },
      {
        panel: 'Ciliated cells',
        tissue: 'Fallopian tube',
        cellTypes: ['Cilia rootlet', 'Cytoplasm'],
      },
      { panel: 'Kidney', tissue: 'Kidney', cellTypes: ['Podocytes', 'Endothelia'] },
    ]);

    const notice = written.get('assets/NOTICE.md');
    expect(notice).toContain('release 26.0 of 2026-11-11: https://v26.proteinatlas.org.');
    expect(notice).toContain('CC BY 4.0');
    expect(notice).toContain('antibody IDs of 7 genes');
    expect(printed.join('\n')).toContain('Release 26.0 of 2026-11-11, ');
  });

  it('sends its requests one after another, a second apart', async () => {
    await run();
    // Three downloads, two panels, and three tissues.
    expect(atlas.times.map((time) => Math.round(time / 1000))).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });

  it('writes the same bytes from the same sources, whenever and wherever it runs', async () => {
    await run();
    const first = Buffer.from(archiveWritten());
    await vi.advanceTimersByTimeAsync(3 * 24 * 3_600_000);
    written.clear();
    await run();
    expect(Buffer.from(archiveWritten()).equals(first)).toBe(true);
    // No time of writing, and an unknown operating system.
    expect([...first.subarray(4, 8), first[9]]).toEqual([0, 0, 0, 0, 255]);
  });
});

describe('a release that disagrees with the tables written by hand', () => {
  it('is not written, and the names are listed', async () => {
    const columns = new Map([
      ...COLUMNS,
      ['t_RNA_omentum', ['Tissue RNA - omentum [nTPM]']] as const,
      ['t_RNA_ureter', ['Tissue RNA - ureter [nTPM]']] as const,
      cohortColumn('Thyroid Carcinoma'),
    ]);
    columns.delete('prognostic_Colon_Adenocarcinoma_(validation)');
    serve({ columns });
    await expect(run()).rejects.toThrow(
      [
        'No class of tissue_rna covers omentum, ureter. See class-groups.ts.',
        'cancer-crosswalk.ts is wrong about the validation cohort of prognostic_Colon_Adenocarcinoma_(validation), prognostic_Thyroid_Carcinoma_(validation).',
      ].join('\n'),
    );
    expect(written.size).toBe(0);
  });

  it('is not written when a label is gone from the form', async () => {
    const fields = Array.from(TEST_SNAPSHOT.fields.values(), (field) =>
      field.name === 'cancer_de_ms_cptac'
        ? {
            ...field,
            slots: field.slots.map((slot) => ({
              ...slot,
              values: (slot.values ?? []).filter((value) => value !== 'Glioblastoma multiforme'),
            })),
          }
        : field,
    );
    serve({ fields: [...fields, PANELS] });
    await expect(run()).rejects.toThrow(
      'HPA no longer lists cancer_de_ms_cptac:Glioblastoma multiforme.',
    );
    expect(written.size).toBe(0);
  });

  it('is not written without multiplex names', async () => {
    serve({ fields: [...TEST_SNAPSHOT.fields.values()] });
    await expect(run()).rejects.toThrow("HPA's search form lists no multiplex panel.");
    expect(written.size).toBe(0);
  });

  it('is not written when a download fails', async () => {
    atlas.on(cellTypesUrl('Kidney', 'Kidney'), fails(500));
    await expect(run()).rejects.toMatchObject({ data: { reason: 'upstream_unavailable' } });
    expect(written.size).toBe(0);
  });
});
