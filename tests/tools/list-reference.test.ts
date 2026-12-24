/**
 * @fileoverview Tests for `hpa_list_reference`: what each topic lists, how a filter
 * finds a name, pages, and the report on the release and data files.
 * @module tests/tools/list-reference.test
 */

import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { describe, expect, it } from 'vitest';
import { settle, until } from '../helpers/clock.js';
import { fails, hangs } from '../helpers/fake-atlas.js';
import { GENE_TABLE_URL } from '../helpers/release-pages.js';
import { TEST_SNAPSHOT } from '../helpers/request-scope.js';
import { expectSameSurfaces } from '../helpers/surfaces.js';
import {
  advanceUntil,
  answered,
  finishOnNewRelease,
  HPA_CREDIT,
  RELEASE_LINE,
  type ToolAnswer,
  useTool,
} from '../helpers/tool-bench.js';

const load = async () =>
  (await import('@/mcp-server/tools/definitions/list-reference.tool.js')).listReferenceTool;
type Answer = ToolAnswer<Awaited<ReturnType<typeof load>>>;

const DISEASE_FILE_URL = 'https://www.proteinatlas.org/download/tsv/blood_pea_disease_de.tsv.zip';

const valuesOf = ({ data }: Answer): string[] => data.entries.map(({ value }) => value);

describe('a topic', () => {
  const bench = useTool(load);

  it.each([
    // The twelve value sources and the three that have classes alone.
    ['sources', 15],
    ['immune_cells', 25],
    ['brain', 62],
    ['cancers', 44],
    ['protein_classes', 32],
    // 150 for diseases, 227 for processes, 130 for functions.
    ['keywords', 507],
    ['locations', 49],
    ['multiplex', 61],
    ['classification_rules', 9],
    ['reliability_labels', 8],
    ['search_fields', 91],
    ['licences', 13],
    ['bulk_files', 13],
  ] as const)('%s has %i entries, the same on both surfaces', async (topic, total) => {
    const answer = await bench.call({ topic, limit: 1000 });
    expect(answer.data).toMatchObject({ topic, total, release: RELEASE_LINE });
    expect(answer.data.entries).toHaveLength(total);
    expect(answer.data.next_offset).toBeUndefined();
    expect(answer.data).not.toHaveProperty('status');
    expect(answer.data.entries.every(({ value }) => value.trim() !== '')).toBe(true);
    expect(answer.data.credit.startsWith(HPA_CREDIT)).toBe(true);
    expect(bench.atlas.requests).toEqual([]);
    expectSameSurfaces(answer);
  });

  it('tissues gives the class group of a name, what has it, and what else it is called', async () => {
    const answer = await bench.call({ topic: 'tissues', filter: 'intestine' });
    // The group itself, then the tissues HPA classes under it, in either source.
    expect(valuesOf(answer)).toEqual([
      'Intestine',
      'colon',
      'duodenum',
      'ileum',
      'jejunum',
      'rectum',
      'small intestine',
    ]);
    expect(answer.data.entries[0]?.description).toBe(
      'Group of colon, duodenum, rectum, and small intestine in tissue_rna; colon, duodenum, ileum, and jejunum in tissue_protein_ms. Accepted there by focus of hpa_get_expression and by elevated_in and value_limits of hpa_search_genes, with the highest value of its members. tissue_rna_gtex has a value for it as a whole.',
    );
    expect(answer.data.entries[1]).toEqual({
      value: 'colon',
      group: 'Intestine',
      sources: [
        'tissue_rna',
        'tissue_rna_hpa',
        'tissue_rna_fantom',
        'tissue_protein_ms',
        'tissue_protein_ihc',
      ],
    });
    expectSameSurfaces(answer);

    const heart = await bench.call({ topic: 'tissues', filter: 'heart' });
    expect(heart.data.entries).toMatchObject([{ value: 'heart muscle', aliases: ['heart'] }]);
  });

  it('says how to use what it lists, and credits what it is from', async () => {
    const multiplex = await bench.call({ topic: 'multiplex', filter: 'pancreas' });
    expect(multiplex.data.entries).toContainEqual({ value: 'Beta cells', group: 'Pancreas' });
    expect(multiplex.data.notice).toBe(
      'Pass one to hpa_search_genes as stained_cell_type, with its group as the tissue. Multiplex names are from release 26.0.',
    );
    const classes = await bench.call({ topic: 'protein_classes' });
    expect(classes.data.credit).toContain('Protein classes include UniProt (CC BY 4.0)');
    expect(classes.data.notice).toBeUndefined();
  });

  it('can be written in any case, and must be one of the list', async () => {
    const { data } = await bench.call({ topic: ' Protein Classes ' as never, limit: 1 });
    expect(data.topic).toBe('protein_classes');
    for (const topic of ['genes', '', undefined]) {
      const failure = await bench.fail({ topic });
      expect(failure.code).toBe(JsonRpcErrorCode.InvalidParams);
      expect(failure.message).toContain('topic');
    }
  });
});

describe('a page', () => {
  const bench = useTool(load);

  it('has 50 entries by default, and the pages together have each name once', async () => {
    const names: string[] = [];
    let offset: number | undefined = 0;
    let pages = 0;
    while (offset !== undefined) {
      const answer: Answer = await bench.call({ topic: 'tissues', offset });
      names.push(...valuesOf(answer));
      expect(answer.data.total).toBe(77);
      expectSameSurfaces(answer);
      offset = answer.data.next_offset;
      pages += 1;
    }
    expect(pages).toBe(2);
    expect(names).toHaveLength(77);
    expect(new Set(names).size).toBe(77);
  });

  it('has at most 1,000 entries, and a larger limit says so', async () => {
    // 1,206 cell lines and the 30 cancers they are grouped by.
    const at = await bench.call({ topic: 'cell_lines', limit: 1000 });
    expect(at.data).toMatchObject({ total: 1236, next_offset: 1000 });
    expect(at.data.entries).toHaveLength(1000);
    expect(at.data.notice).not.toContain('limit');

    const over = await bench.call({ topic: 'cell_lines', limit: 1001 });
    expect(over.data.entries).toHaveLength(1000);
    expect(over.data.next_offset).toBe(1000);
    expect(over.data.notice).toBe(
      'limit was 1,001; this tool returns at most 1,000 per call. If the answer has a next_offset, pass it to continue. cancer of hpa_find_cell_lines takes groups, elevated_in of hpa_search_genes takes groups and lines, and focus takes lines alone. A group as filter lists its lines.',
    );
    expectSameSurfaces(over);

    const last = await bench.call({ topic: 'cell_lines', limit: 1000, offset: 1000 });
    expect(last.data.entries).toHaveLength(236);
    expect(last.data.next_offset).toBeUndefined();
  });

  it('past the end has no entries, and says how many there are', async () => {
    const answer = await bench.call({ topic: 'locations', offset: 49 });
    expect(answer.data).toMatchObject({ entries: [], total: 49 });
    expect(answer.data.next_offset).toBeUndefined();
    expect(answer.data.notice).toBe('offset 49 is past the end: the total is 49.');
    expectSameSurfaces(answer);
  });

  it.each([
    ['limit', 0],
    ['limit', 'all'],
    ['offset', -1],
  ])('refuses %s %s', async (field, value) => {
    const failure = await bench.fail({ topic: 'tissues', [field]: value });
    expect(failure.code).toBe(JsonRpcErrorCode.InvalidParams);
    expect(failure.message).toContain(field);
  });
});

describe('a filter', () => {
  const bench = useTool(load);

  it.each([
    ['tissues', 'COLON', ['colon']],
    ['cell_types', 'm\u00fcller', ['Müller glia']],
    ['cell_types', 'Mu\u0308ller', ['Müller glia']],
    ['cell_types', 'muller', ['Müller glia']],
    ['cell_types', 'T‑cells', ['T-cells', 'CD4 T-cells', 'CD8 T-cells']],
    ['cell_types', 'T–cells', ['T-cells', 'CD4 T-cells', 'CD8 T-cells']],
    ['brain', 'midbrain-hindbrain', ['Midbrain–hindbrain inhibitory neurons']],
    ['cancers', 'hcc', ['Liver Hepatocellular Carcinoma']],
    ['locations', 'golgi', ['Golgi apparatus']],
    ['keywords', 'Diabetes', ['Diabetes insipidus', 'Diabetes mellitus']],
    ['keywords', 'Alzheimer’s disease', ['Alzheimer disease']],
  ] as const)('of %s finds %j', async (topic, filter, expected) => {
    const answer = await bench.call({ topic, filter });
    expect(valuesOf(answer)).toEqual(expected);
    expect(answer.data.total).toBe(expected.length);
  });

  it('that names a group of cell lines lists its lines', async () => {
    const answer = await bench.call({ topic: 'cell_lines', filter: 'liver cancer' });
    expect(answer.data.entries[0]).toMatchObject({ value: 'Liver cancer', count: 24 });
    expect(answer.data.entries).toHaveLength(25);
    expect(answer.data.entries[2]).toMatchObject({ value: 'Hep-G2', group: 'Liver cancer' });
    expectSameSurfaces(answer);
  });

  it('finds the lines of a group by another name the group has', async () => {
    const { data } = await bench.call({ topic: 'cell_lines', filter: 'renal cancer' });
    expect(data.entries[0]).toMatchObject({ value: 'Kidney cancer' });
    const lines = data.entries.slice(1);
    expect(lines).toHaveLength(data.entries[0]?.count ?? 0);
    expect(lines.map(({ value }) => value)).toContain('786-O');
    expect(new Set(lines.map(({ group }) => group))).toEqual(new Set(['Kidney cancer']));
  });

  it.each([
    ['CD8+ T cells', ['memory CD8 T-cell', 'naive CD8 T-cell']],
    ['\u03b3\u03b4', ['gdT-cell']],
  ])('finds an immune cell as papers write it: %j', async (filter, values) => {
    const { data } = await bench.call({ topic: 'immune_cells', filter });
    expect(data.entries.map(({ value }) => value).sort()).toEqual(values);
  });

  it('that names a search field lists its values', async () => {
    const answer = await bench.call({ topic: 'search_fields', filter: 'Chromosome' });
    expect(answer.data.entries[0]).toMatchObject({ value: 'chromosome', count: 26 });
    expect(answer.data.entries).toHaveLength(27);
    expect(answer.data.entries[1]).toEqual({
      value: '1',
      group: 'chromosome',
      description: 'Chromosome',
    });
    expectSameSurfaces(answer);
  });

  it('lists dependent search_fields slots as checked with parent context, while keeping free-text fields unchecked', async () => {
    const fields = await bench.call({ topic: 'search_fields', limit: 100 });
    const byName = new Map(fields.data.entries.map((entry) => [entry.value, entry]));

    for (const dependentField of [
      'protein_class',
      'normal_expression',
      'ce_enriched',
      'st_niche_category',
      'conservation_category',
      'conservation_overlap',
      'uniprot_keyword',
      'multiplex_tissue',
    ]) {
      const description = byName.get(dependentField)?.description ?? '';
      expect(description, dependentField).toContain('depends on');
      expect(description, dependentField).not.toContain('not checked');
    }

    for (const freeText of ['all', 'gene_name', 'external_id', 'ihc_patient_id', 'interaction']) {
      expect(byName.get(freeText)?.description, freeText).toContain('any text, not checked');
    }

    const conservation = await bench.call({
      topic: 'search_fields',
      filter: 'conservation_category',
    });
    expect(conservation.data.entries).toContainEqual({
      value: 'Complete conservation (Region elevated)',
      group: 'conservation_category',
      description: 'Category (Brain)',
    });
    expectSameSurfaces(conservation);

    const brainOnly = await bench.call({
      topic: 'search_fields',
      filter: 'conservation_category Brain',
    });
    expect(valuesOf(brainOnly)).toContain('Complete conservation (Region elevated)');
    expect(valuesOf(brainOnly)).not.toContain('Complete conservation (Tissue elevated)');
    expectSameSurfaces(brainOnly);

    const ce = await bench.call({ topic: 'search_fields', filter: 'ce_enriched Liver' });
    expect(ce.data.entries).toContainEqual({
      value: 'Hepatocytes_1',
      group: 'ce_enriched',
      description: 'Cell type (Liver)',
    });
    expectSameSurfaces(ce);
  });

  it('that finds nothing says where else the name is', async () => {
    const beta = await bench.call({ topic: 'cell_types', filter: 'beta' });
    expect(beta.data).toMatchObject({ entries: [], total: 0 });
    expect(beta.data.notice).toBe(
      'Nothing under cell_types contains "beta". "Beta cells" is listed under multiplex. diseases was not searched.',
    );
    expect(beta.text).toContain('**Entries that match:** 0');
    expectSameSurfaces(beta);

    const typo = await bench.call({ topic: 'tissues', filter: 'livr' });
    expect(typo.data.notice).toBe(
      'Nothing under tissues contains "livr". No other topic has it, but diseases was not searched. Similar names here: liver.',
    );
  });

  it('is repeated in the notice as it was written, and as text alone', async () => {
    const answer = await bench.call({ topic: 'tissues', filter: '[x](http://a.b) *q* | r' });
    expect(answer.data.notice).toContain('"[x](http://a.b) *q* | r"');
    expect(answer.text).not.toContain('[x](http://a.b)');
    expect(answer.text).not.toContain('*q* ');
    expectSameSurfaces(answer);
  });

  it('without a letter is left out and said so, and a blank one is none', async () => {
    const signs = await bench.call({ topic: 'locations', filter: ' — ’ ' });
    expect(signs.data.total).toBe(49);
    expect(signs.data.notice).toBe('filter holds no letter or digit, so it was left out.');
    const blank = await bench.call({ topic: 'locations', filter: '  ' });
    expect(blank.data.total).toBe(49);
    expect(blank.data.notice).toBeUndefined();
  });

  it('has at most 200 characters', async () => {
    const at = await bench.call({ topic: 'locations', filter: 'x'.repeat(200) });
    expect(at.data.total).toBe(0);
    const over = await bench.fail({ topic: 'locations', filter: 'x'.repeat(201) });
    expect(over.code).toBe(JsonRpcErrorCode.InvalidParams);
  });
});

describe('diseases', () => {
  const bench = useTool(load);
  const { atlas } = bench;

  it('come from the plasma file, with what each was compared to', async () => {
    await bench.readFiles('blood_pea_disease_de');
    const answer = await bench.call({ topic: 'diseases' });
    expect(answer.data.entries).toEqual([
      {
        value: 'Glioma',
        group: 'Cancer',
        description: 'Controls: healthy, class, all_other (Olink).',
      },
      {
        value: 'Malaria',
        group: 'Infection',
        description: 'Controls: all_other (SomaScan).',
      },
      {
        value: 'Meningioma',
        group: 'Cancer',
        description: 'Controls: healthy, class, all_other (Olink).',
      },
      {
        value: 'Vasculitis',
        group: 'Autoimmune',
        description: 'Controls: all_other (Olink); all_other (SomaScan).',
      },
    ]);
    expect(answer.data.credit).toBe(
      `${HPA_CREDIT} Plasma disease profiles: Álvez MB et al., Science 2025, doi:10.1126/science.adx2678.`,
    );
    expectSameSurfaces(answer);

    const cancers = await bench.call({ topic: 'diseases', filter: 'cancer' });
    expect(valuesOf(cancers)).toEqual(['Glioma', 'Meningioma']);
    const none = await bench.call({ topic: 'diseases', filter: 'xyzzy' });
    expect(none.data.notice).toBe(
      'Nothing under diseases contains "xyzzy". No other topic has it.',
    );
  });

  it('wait for a file that is downloading, up to the time of the call', async () => {
    atlas.on(DISEASE_FILE_URL, hangs);
    const failure = await bench.fail({ topic: 'diseases' });
    expect(failure).toMatchObject({
      code: JsonRpcErrorCode.ServiceUnavailable,
      reason: 'data_loading',
      data: { retryAfter: 10, retryable: true },
      recovery:
        'Wait the seconds in retryAfter, then repeat this same call. hpa_list_reference with topic data_status shows progress.',
    });
  });

  it('fail with the cause that data_status names', async () => {
    atlas.on(DISEASE_FILE_URL, fails(404));
    const call = bench.start({ topic: 'diseases' });
    await until(() => atlas.urls.includes(DISEASE_FILE_URL));
    const failure = await settle(call);
    expect(failure).toMatchObject({
      code: JsonRpcErrorCode.ServiceUnavailable,
      reason: 'data_load_failed',
      recovery:
        'Repeat the call after the seconds in retryAfter. hpa_list_reference with topic data_status names the file and the cause.',
    });

    const status = await bench.call({ topic: 'data_status' });
    const file = status.data.status?.files.find(({ file }) => file === 'blood_pea_disease_de');
    expect(file).toMatchObject({
      state: 'failed',
      last_error: 'The Human Protein Atlas no longer serves this file as it did before.',
    });
    expect(Date.parse(file?.retry_at ?? '')).toBeGreaterThan(Date.now());
    expectSameSurfaces(status);
  });

  it('end with the cancellation when the caller leaves', async () => {
    atlas.on(DISEASE_FILE_URL, hangs);
    const caller = new AbortController();
    const call = bench.start({ topic: 'diseases' }, { signal: caller.signal });
    await until(() => atlas.urls.includes(DISEASE_FILE_URL));
    caller.abort(new Error('The user pressed stop.'));
    expect(await settle(call)).toMatchObject({
      code: JsonRpcErrorCode.RequestCancelled,
      message: 'The user pressed stop.',
    });
  });
});

describe('data_status', () => {
  const bench = useTool(load);
  const { atlas } = bench;

  it('reports the release and every data file, and loads none', async () => {
    const answer = await bench.call({ topic: 'data_status' });
    expect(answer.data).toMatchObject({ topic: 'data_status', entries: [], total: 0 });
    expect(answer.data.notice).toBeUndefined();
    const { files, checked_at, ...status } = answer.data.status ?? { files: [] };
    expect(status).toEqual({
      release: '26.0',
      release_date: '2026-11-11',
      snapshot: 'bundled',
      storage: 'disk',
    });
    // HPA was asked a second ago, before the first call.
    expect(Date.parse(checked_at ?? '')).toBe(Date.now() - 1000);
    expect(files).toEqual([
      ...['rna_tissue_hpa', 'rna_tissue_gtex', 'rna_tissue_fantom'].map((file) => ({
        file,
        used_by: ['hpa_get_expression'],
        state: 'not_loaded',
      })),
      { file: 'cancer_data', used_by: ['hpa_get_cancer_evidence'], state: 'not_loaded' },
      {
        file: 'cancer_cptac',
        used_by: ['hpa_get_cancer_evidence', 'hpa_search_genes'],
        state: 'not_loaded',
      },
      { file: 'interaction_consensus', used_by: ['hpa_get_gene'], state: 'not_loaded' },
      {
        file: 'blood_pea_disease_de',
        used_by: ['hpa_search_disease_proteins', 'hpa_list_reference'],
        state: 'not_loaded',
      },
      { file: 'rna_cell_lines', used_by: ['hpa_find_cell_lines'], state: 'not_loaded' },
      {
        file: 'rna_cell_line_tcga_comparison',
        used_by: ['hpa_find_cell_lines'],
        state: 'not_loaded',
      },
    ]);
    expect(atlas.requests).toEqual([]);
    expectSameSurfaces(answer);
  });

  it('counts the rows of a file that is ready', async () => {
    await bench.readFiles('rna_tissue_hpa');
    const answer = await bench.call({ topic: 'data_status' });
    expect(answer.data.status?.files[0]).toMatchObject({ state: 'ready', rows: 7 });
    expectSameSurfaces(answer);
  });

  it('has nothing to filter', async () => {
    const answer = await bench.call({ topic: 'data_status', filter: 'cancer' });
    expect(answer.data.notice).toBe('filter does not apply to data_status.');
    expect(answer.data.status?.files).toHaveLength(9);
    expectSameSurfaces(answer);
  });

  it('shows a file that is loading', async () => {
    atlas.on(DISEASE_FILE_URL, hangs);
    const waiting = bench.start({ topic: 'diseases' });
    await until(() => atlas.urls.includes(DISEASE_FILE_URL));
    const answer = answered(await bench.start({ topic: 'data_status' })) as Answer;
    const file = answer.data.status?.files.find(({ file }) => file === 'blood_pea_disease_de');
    expect(file).toMatchObject({ file: 'blood_pea_disease_de', state: 'loading' });
    await settle(waiting);
  });
});

describe('with HPA_CLAMP_LIMITS=false', () => {
  const bench = useTool(load, { env: { HPA_CLAMP_LIMITS: 'false' } });

  it('a limit over 1,000 is refused, and one at it is not', async () => {
    expect(await bench.fail({ topic: 'cell_lines', limit: 1001 })).toMatchObject({
      code: JsonRpcErrorCode.ValidationError,
      reason: 'limit_too_large',
      message: 'limit was 1,001, and this tool returns at most 1,000 per call.',
      recovery:
        'Repeat the call with limit at or below the cap named in this error, then continue with offset.',
    });
    const { data } = await bench.call({ topic: 'cell_lines', limit: 1000 });
    expect(data.entries).toHaveLength(1000);
  });
});

describe('when HPA moves to another release', () => {
  const bench = useTool(load);
  const next = { version: '27.0', date: '2027-05-05' };

  it('during a call, the names are read again from it', async () => {
    bench.publish(next);
    const answer = answered(
      await finishOnNewRelease(bench.atlas, '27.0', bench.start({ topic: 'multiplex' })),
    ) as Answer;
    expect(answer.data.release).toBe('27.0, 2027-05-05');
    expect(answer.data.credit).toMatch(/^Human Protein Atlas \(v27\./);
    // The search form has no multiplex names, so they stay as they were.
    expect(answer.data.total).toBe(61);
    expect(answer.data.notice).toBe(
      'The Human Protein Atlas moved to release 27.0 during this call, so everything here was read again from it. Pass one to hpa_search_genes as stained_cell_type, with its group as the tissue. Multiplex names are from release 26.0 and HPA now serves 27.0, so some may have changed.',
    );
    expect(answer.text.split('**Notice:**')).toHaveLength(2);
    expectSameSurfaces(answer);

    const types = await bench.call({ topic: 'cell_types', limit: 1000 });
    expect(types.data.release).toBe('27.0, 2027-05-05');
    expect(types.data.notice).toBeUndefined();
    expect(valuesOf(types)).toContain(TEST_SNAPSHOT.names.values.cell_type_rna.entries[0]?.value);

    const searchFields = await bench.call({ topic: 'search_fields', filter: 'protein_class' });
    expect(searchFields.data.notice).toContain(
      'Dependent search values are from release 26.0 and HPA now serves 27.0, so some may have changed.',
    );
    expectSameSurfaces(searchFields);

    const status = await bench.call({ topic: 'data_status' });
    expect(status.data.status).toMatchObject({ release: '27.0', snapshot: 'refreshed' });
  });

  it('whose names never come, the answer rests on the known one, and a new call gives up', async () => {
    bench.publish(next);
    bench.atlas.on(GENE_TABLE_URL, hangs);
    const early = bench.start({ topic: 'locations' });
    await advanceUntil(() => bench.atlas.urls.includes(GENE_TABLE_URL));
    const late = bench.start({ topic: 'locations' });

    const answer = answered(await settle(early)) as Answer;
    expect(answer.data.release).toBe(RELEASE_LINE);
    expect(answer.data.total).toBe(49);
    expect(answer.data.notice).toContain(
      'now serves release 27.0, whose names this server could not read yet',
    );
    expectSameSurfaces(answer);

    expect(await settle(late)).toMatchObject({
      code: JsonRpcErrorCode.Timeout,
      reason: 'deadline_exceeded',
      recovery: 'Repeat this same call. Parts already read are kept, so it continues from there.',
    });
  });
});
