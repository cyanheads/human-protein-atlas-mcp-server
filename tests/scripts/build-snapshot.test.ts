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
const AJAX_URL = 'https://www.proteinatlas.org/search_ajax.php';

const ajaxUrl = (field: string, query: Record<string, string>) => {
  const search = Object.entries({ field, ...query })
    .map(([name, value]) => `${name}=${encodeURIComponent(value)}`)
    .join('&');
  return `${AJAX_URL}?${search}`;
};

const atlas = useFakeAtlas();
let printed: string[] = [];

beforeEach(() => {
  written.clear();
  printed = [];
  vi.spyOn(console, 'log').mockImplementation((line: string) => void printed.push(line));
  serve({});
  atlas
    // multiplex_tissue: 2 panels + 3 tissues = 5 requests
    .on(
      ajaxUrl('multiplex_tissue', { input: 'multiplex_panel', term: 'Kidney' }),
      sends(options('Any', 'Kidney')),
    )
    .on(
      ajaxUrl('multiplex_tissue', { input: 'multiplex_panel', term: 'Ciliated cells' }),
      sends(options('Any', 'Bronchus', 'Fallopian tube')),
    )
    .on(
      ajaxUrl('multiplex_tissue', {
        input: 'multiplex_tissue_select',
        term: 'Kidney',
        parentField: 'multiplex_panel',
        parentValue: 'Kidney',
      }),
      sends(options('Any', 'Podocytes', 'Endothelia')),
    )
    .on(
      ajaxUrl('multiplex_tissue', {
        input: 'multiplex_tissue_select',
        term: 'Bronchus',
        parentField: 'multiplex_panel',
        parentValue: 'Ciliated cells',
      }),
      sends(options('Any', 'Cytoplasm')),
    )
    .on(
      ajaxUrl('multiplex_tissue', {
        input: 'multiplex_tissue_select',
        term: 'Fallopian tube',
        parentField: 'multiplex_panel',
        parentValue: 'Ciliated cells',
      }),
      sends(options('Any', 'Cilia rootlet', 'Cytoplasm')),
    )
    // protein_class: 2 classes (1 empty, 1 with subclasses) = 2 requests
    .on(ajaxUrl('protein_class', { input: 'main_class', term: 'Biomarker genes' }), sends(''))
    .on(
      ajaxUrl('protein_class', { input: 'main_class', term: 'Enzymes' }),
      sends(options('Any', 'ENZYME proteins', 'Oxidoreductases')),
    )
    // normal_expression: 3 tissues + 4 unique cells = 7 requests
    .on(
      ajaxUrl('normal_expression', { input: 'normal_tissue', term: 'Any' }),
      sends(
        options('Any', 'Hepatocytes', 'Enterocytes - Gradient', 'Enterocytes - Organelle pattern'),
      ),
    )
    .on(
      ajaxUrl('normal_expression', { input: 'normal_tissue', term: 'Liver' }),
      sends(options('Any', 'Hepatocytes')),
    )
    .on(
      ajaxUrl('normal_expression', { input: 'normal_tissue', term: 'Colon' }),
      sends(options('Any', 'Enterocytes - Gradient', 'Enterocytes - Organelle pattern')),
    )
    .on(
      ajaxUrl('normal_expression', {
        input: 'normal_cell',
        term: 'Any',
        parentField: 'normal_tissue',
        parentValue: 'Any',
      }),
      sends(options('Descending', 'Ascending', 'Not detected', 'Low', 'Medium', 'High')),
    )
    .on(
      ajaxUrl('normal_expression', {
        input: 'normal_cell',
        term: 'Hepatocytes',
        parentField: 'normal_tissue',
        parentValue: 'Liver',
      }),
      sends(options('Not detected', 'Low', 'Medium', 'High')),
    )
    .on(
      ajaxUrl('normal_expression', {
        input: 'normal_cell',
        term: 'Enterocytes - Gradient',
        parentField: 'normal_tissue',
        parentValue: 'Colon',
      }),
      sends(options('Descending', 'Ascending')),
    )
    .on(
      ajaxUrl('normal_expression', {
        input: 'normal_cell',
        term: 'Enterocytes - Organelle pattern',
        parentField: 'normal_tissue',
        parentValue: 'Colon',
      }),
      sends(options('No', 'Yes')),
    )
    // ce_enriched: 1 tissue + 1 score probe = 2 requests
    .on(
      ajaxUrl('ce_enriched', { input: 'ce_tissue', term: 'Liver' }),
      sends(options('Hepatocytes_1', 'Hepatocytes_2')),
    )
    .on(
      ajaxUrl('ce_enriched', {
        input: 'ce_cell',
        term: 'Hepatocytes_1',
        parentField: 'ce_tissue',
        parentValue: 'Liver',
      }),
      sends(options('Very high', 'High', 'Moderate')),
    )
    // st_niche_category: 2 regions + 1 category probe = 3 requests
    .on(
      ajaxUrl('st_niche_category', { input: 'st_niche_category_region', term: 'Any' }),
      sends(options('Any')),
    )
    .on(
      ajaxUrl('st_niche_category', { input: 'st_niche_category_region', term: 'Hippocampus' }),
      sends(options('Any', 'CA1', 'Neuronal 2  (interneuron)')),
    )
    .on(
      ajaxUrl('st_niche_category', {
        input: 'st_niche_category_niche',
        term: 'CA1',
        parentField: 'st_niche_category_region',
        parentValue: 'Hippocampus',
      }),
      sends(
        options(
          'Not detected',
          'Niche enriched',
          'Group enriched',
          'Niche enhanced',
          'Low niche specificity',
        ),
      ),
    )
    // conservation_category & conservation_overlap: Brain runs = 2 requests
    .on(
      ajaxUrl('conservation_category', { input: 'conservation_category_run', term: 'Brain' }),
      sends(options('Complete conservation (Region elevated)', 'Unassessed')),
    )
    .on(
      ajaxUrl('conservation_overlap', { input: 'conservation_overlap_run', term: 'Brain' }),
      sends(options('Complete overlap (Region elevated)', 'Unclassified')),
    );
});

afterEach(() => {
  vi.restoreAllMocks();
});

const options = (...names: string[]) => names.map((name) => `<option>${name}</option>`).join('');

const cellTypesUrl = (tissue: string, panel: string) =>
  ajaxUrl('multiplex_tissue', {
    input: 'multiplex_tissue_select',
    term: tissue,
    parentField: 'multiplex_panel',
    parentValue: panel,
  });

const PANELS: SearchField = {
  name: 'multiplex_tissue',
  slots: [
    { label: 'Antibody panel', multiple: false, values: ['Any', 'Ciliated cells', 'Kidney'] },
    { label: 'Tissue', multiple: false },
    { label: 'Main location', multiple: true },
  ],
};

const COMPACT_DEPENDENT_FIELDS: readonly SearchField[] = [
  {
    name: 'protein_class',
    slots: [
      { label: 'Class', multiple: false, values: ['Biomarker genes', 'Enzymes'] },
      { label: 'Subclass', multiple: false },
    ],
  },
  {
    name: 'normal_expression',
    slots: [
      { label: 'Tissue', multiple: false, values: ['Any', 'Liver', 'Colon'] },
      { label: 'Cell type', multiple: false },
      { label: 'Expression', multiple: true },
    ],
  },
  {
    name: 'ce_enriched',
    slots: [
      { label: 'Tissue', multiple: false, values: ['Liver'] },
      { label: 'Cell type', multiple: true },
      { label: 'Enrichment', multiple: true },
    ],
  },
  {
    name: 'st_niche_category',
    slots: [
      { label: 'Region', multiple: false, values: ['Any', 'Hippocampus'] },
      { label: 'Niche', multiple: false },
      { label: 'Category', multiple: true },
    ],
  },
  {
    name: 'conservation_category',
    slots: [
      { label: 'Data', multiple: false, values: ['Tissue', 'Brain'] },
      {
        label: 'Category',
        multiple: true,
        values: ['Complete conservation (Tissue elevated)', 'Unassessed'],
      },
    ],
  },
  {
    name: 'conservation_overlap',
    slots: [
      { label: 'Data', multiple: false, values: ['Tissue', 'Brain'] },
      { label: 'Species', multiple: true, values: ['Any', 'Mouse'] },
      {
        label: 'Category',
        multiple: true,
        values: ['Complete overlap (Tissue elevated)', 'Unclassified'],
      },
    ],
  },
];

const REPLACED = new Set(COMPACT_DEPENDENT_FIELDS.map(({ name }) => name));

const DEFAULT_FIELDS: readonly SearchField[] = [
  ...Array.from(TEST_SNAPSHOT.fields.values()).filter(({ name }) => !REPLACED.has(name)),
  ...COMPACT_DEPENDENT_FIELDS,
  PANELS,
];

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
  fields = DEFAULT_FIELDS,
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
  it('writes the snapshot of the release that HPA serves, with dependent options and credits', async () => {
    await run();
    expect([...written.keys()]).toEqual(['assets/snapshot.json.gz', 'assets/NOTICE.md']);

    const text = gunzipSync(archiveWritten()).toString('utf8');
    const { dependentOptionsRelease, fields, genes, multiplexRelease, multiplexTissues, release } =
      await decodeSnapshot(text, 'bundled');
    expect(release).toEqual(RELEASE);
    expect(multiplexRelease).toEqual(RELEASE);
    expect(dependentOptionsRelease).toEqual(RELEASE);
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

    expect(
      fields.get('protein_class')?.slots[1]?.dependent?.byParent.get('Biomarker genes'),
    ).toEqual([]);
    expect(fields.get('protein_class')?.slots[1]?.dependent?.byParent.get('Enzymes')).toEqual([
      'Any',
      'ENZYME proteins',
      'Oxidoreductases',
    ]);
    expect(
      fields.get('normal_expression')?.slots[2]?.dependent?.byParent.get('Enterocytes - Gradient'),
    ).toEqual(['Descending', 'Ascending']);
    expect(
      fields
        .get('normal_expression')
        ?.slots[2]?.dependent?.byParent.get('Enterocytes - Organelle pattern'),
    ).toEqual(['No', 'Yes']);
    expect(fields.get('normal_expression')?.slots[2]?.dependent?.byParent.get('Any')).toEqual([
      'Descending',
      'Ascending',
      'Not detected',
      'Low',
      'Medium',
      'High',
    ]);
    expect(fields.get('ce_enriched')?.slots[1]?.dependent?.byParent.get('Liver')).toEqual([
      'Hepatocytes_1',
      'Hepatocytes_2',
    ]);
    expect(fields.get('ce_enriched')?.slots[2]?.values).toEqual(['Very high', 'High', 'Moderate']);
    expect(
      fields.get('st_niche_category')?.slots[1]?.dependent?.byParent.get('Hippocampus'),
    ).toContain('Neuronal 2  (interneuron)');
    expect(fields.get('conservation_category')?.slots[1]?.dependent?.byParent.get('Brain')).toEqual(
      ['Complete conservation (Region elevated)', 'Unassessed'],
    );
    expect(fields.get('conservation_overlap')?.slots[2]?.dependent?.parents).toEqual([0]);
    expect(fields.get('conservation_overlap')?.slots[2]?.dependent?.byParent.get('Brain')).toEqual([
      'Complete overlap (Region elevated)',
      'Unclassified',
    ]);

    const notice = written.get('assets/NOTICE.md');
    expect(notice).toContain('release 26.0 of 2026-11-11: https://v26.proteinatlas.org.');
    expect(notice).toContain('CC BY 4.0');
    expect(notice).toContain('antibody IDs of 7 genes');
    expect(notice).toContain('dependent search-form option lists');
    expect(printed.join('\n')).toContain('Release 26.0 of 2026-11-11, ');
  });

  it('sends its requests one after another, a second apart', async () => {
    await run();
    // 3 downloads + 5 multiplex + 2 protein_class + 7 normal_expression + 2 ce_enriched + 3 st_niche + 2 conservation = 24
    expect(atlas.times.map((time) => Math.round(time / 1000))).toEqual(
      Array.from({ length: 24 }, (_, second) => second),
    );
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
    const fields = DEFAULT_FIELDS.map((field) =>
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
    serve({ fields });
    await expect(run()).rejects.toThrow(
      'HPA no longer lists cancer_de_ms_cptac:Glioblastoma multiforme.',
    );
    expect(written.size).toBe(0);
  });

  it('is not written without multiplex names', async () => {
    serve({ fields: DEFAULT_FIELDS.filter(({ name }) => name !== 'multiplex_tissue') });
    await expect(run()).rejects.toThrow("HPA's search form lists no multiplex panel.");
    expect(written.size).toBe(0);
  });

  it('is not written when a required dependent option list is empty', async () => {
    atlas.on(ajaxUrl('ce_enriched', { input: 'ce_tissue', term: 'Liver' }), sends(''));
    await expect(run()).rejects.toThrow("HPA's search form returned no options for ce_enriched");
    expect(written.size).toBe(0);
  });

  it('is not written when a download fails', async () => {
    atlas.on(cellTypesUrl('Kidney', 'Kidney'), fails(500));
    await expect(run()).rejects.toMatchObject({ data: { reason: 'upstream_unavailable' } });
    expect(written.size).toBe(0);
  });
});
