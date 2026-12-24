/**
 * @fileoverview Tests for building a snapshot from HPA's pages and gene table, and
 * for what makes a build stop.
 * @module tests/services/vocabulary/snapshot-builder.test
 */

import { describe, expect, it } from 'vitest';
import { encodeSnapshot } from '@/services/vocabulary/snapshot.js';
import { buildSnapshot } from '@/services/vocabulary/snapshot-builder.js';
import type { SearchField, SnapshotSources } from '@/services/vocabulary/types.js';
import { SNAPSHOT_JSON } from '../../helpers/fixtures.js';
import { dataAccessPage, geneTable, homePage } from '../../helpers/release-pages.js';
import { TEST_SNAPSHOT } from '../../helpers/request-scope.js';

const RELEASE = { version: '26.0', date: '2026-11-11' };

const sources = (changes: Partial<SnapshotSources> = {}): SnapshotSources => ({
  homeHtml: homePage(RELEASE),
  dataAccessHtml: dataAccessPage(),
  geneTable: geneTable(),
  multiplex: { release: RELEASE, tissues: TEST_SNAPSHOT.multiplexTissues },
  ...changes,
});

/** The search form without some values of one field's part. */
const formWithout = (field: string, slot: number, ...gone: string[]): SearchField[] =>
  Array.from(TEST_SNAPSHOT.fields.values(), (held) =>
    held.name === field
      ? {
          ...held,
          slots: held.slots.map((part, index) =>
            index === slot && part.values
              ? { ...part, values: part.values.filter((value) => !gone.includes(value)) }
              : part,
          ),
        }
      : held,
  );

describe('a build', () => {
  it('gives the snapshot that was stored from the same release', () => {
    expect(JSON.parse(encodeSnapshot(buildSnapshot(sources())))).toEqual(JSON.parse(SNAPSHOT_JSON));
  });

  it('gives the same text for the same sources', () => {
    expect(encodeSnapshot(buildSnapshot(sources()))).toBe(encodeSnapshot(buildSnapshot(sources())));
  });

  it('has the release of the page, and keeps the one the multiplex names are from', () => {
    const built = buildSnapshot(
      sources({ homeHtml: homePage({ version: '27.0', date: '2027-11-01' }) }),
    );
    expect(built.release).toEqual({ version: '27.0', date: '2027-11-01' });
    expect(built.multiplexRelease).toEqual(RELEASE);
    expect(built.origin).toBe('refreshed');
  });

  it('fills the parts the form loads later from the gene table and the multiplex names', () => {
    const unfilled = { label: 'Part', multiple: true };
    const fields = [
      ...Array.from(TEST_SNAPSHOT.fields.values()).filter(({ name }) => name !== 'uniprot_keyword'),
      {
        name: 'uniprot_keyword',
        slots: [
          {
            label: 'Category',
            multiple: false,
            values: ['Biological process', 'Molecular function', 'Disease'],
          },
          unfilled,
        ],
      },
      {
        name: 'multiplex_tissue',
        slots: [
          { label: 'Antibody panel', multiple: false, values: ['Any', 'Kidney', 'Pancreas'] },
          unfilled,
          unfilled,
        ],
      },
    ];
    const built = buildSnapshot(
      sources({
        homeHtml: homePage(RELEASE, fields),
        multiplex: {
          release: RELEASE,
          tissues: [
            { panel: 'Kidney', tissue: 'Kidney', cellTypes: ['Podocytes', 'Endothelia'] },
            { panel: 'Pancreas', tissue: 'Pancreas', cellTypes: ['Beta cells', 'Endothelia'] },
          ],
        },
      }),
    );
    expect(built.fields.get('uniprot_keyword')?.slots[1]?.values).toEqual(
      expect.arrayContaining(['Epilepsy', 'Acute phase', 'Actin-binding']),
    );
    expect(built.fields.get('multiplex_tissue')?.slots.map(({ values }) => values)).toEqual([
      ['Any', 'Kidney', 'Pancreas'],
      ['Any', 'Kidney', 'Pancreas'],
      ['Any', 'Podocytes', 'Endothelia', 'Beta cells'],
    ]);
  });
});

describe('a release that no longer fits', () => {
  it.each([
    ['a cancer label', 'prognostic', 0, 'Kidney Chromophobe'],
    ['a label of the protein data', 'cancer_de_ms_cptac', 0, 'Renal cell carcinoma'],
    ['a class group', 'tissue_category_rna', 0, 'Lymphoid tissue'],
    ['a class', 'dvp_category', 1, 'Group enriched'],
    ['a class among neurons', 'sc_brain_region_neuron_category_rna', 1, 'Is highest expressed'],
    ['a verdict', 'prognostic', 1, 'Favorable - validated prognostic'],
    ['a direction', 'cancer_de_ms_cptac', 1, 'Upregulated'],
    ['a place of secretion', 'sa_location', 0, 'Secreted to blood'],
    ['the main location', 'subcell_location', 1, 'Main location'],
  ])('stops the build and names %s that is gone', (_, field, slot, value) => {
    const homeHtml = homePage(RELEASE, formWithout(field, slot, value));
    expect(() => buildSnapshot(sources({ homeHtml }))).toThrow(
      `HPA no longer lists ${field}:${value}.`,
    );
  });

  it('names everything that is gone at once', () => {
    const homeHtml = homePage(
      RELEASE,
      Array.from(TEST_SNAPSHOT.fields.values()).filter(({ name }) => name !== 'sa_location'),
    );
    expect(() => buildSnapshot(sources({ homeHtml }))).toThrow(
      /^HPA no longer lists sa_location:Secreted to blood, .*sa_location:Immunoglobulin genes\.$/,
    );
  });

  it.each([
    ['tissue_rna', 't_RNA_'],
    ['cell_type_rna', 'sc_RNA_'],
    ['cell_line_rna', 'cell_RNA_'],
    ['tissue_protein_ihc', 'ct_APE_'],
  ])('stops the build when %s has no column left', (source, prefix) => {
    const columns = new Map(
      [...TEST_SNAPSHOT.columns].filter(([id]) => !id.startsWith(prefix) || id === `${prefix}_tau`),
    );
    expect(() => buildSnapshot(sources({ dataAccessHtml: dataAccessPage(columns) }))).toThrow(
      `HPA's column list has no values for ${source}.`,
    );
  });

  it.each([
    ['t_RNA_liver', 'Tissue RNA of liver', 'HPA\'s column "Tissue RNA of liver" names no tissue'],
    [
      'ct_APE_liver',
      'Tissue Cell type Annotation (IH) - liver',
      'HPA\'s staining column "liver" names no cell type.',
    ],
    [
      'cell_RNA_moon_cancer',
      'Cell line RNA - LUNA [nTPM]',
      'HPA lists no cell line group for cell_RNA_moon_cancer.',
    ],
  ])('stops the build when a column is worded differently: %s', (id, header, message) => {
    const columns = new Map([...TEST_SNAPSHOT.columns, [id, [header]]]);
    expect(() => buildSnapshot(sources({ dataAccessHtml: dataAccessPage(columns) }))).toThrow(
      message,
    );
  });
});
