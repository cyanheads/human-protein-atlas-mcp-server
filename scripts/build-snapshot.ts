#!/usr/bin/env bun
/**
 * @fileoverview Writes the snapshot that ships with the package,
 * `assets/snapshot.json.gz`, and its credits, `assets/NOTICE.md`, from the release
 * the Human Protein Atlas serves now. It fetches the form, column list, gene table,
 * multiplex names, and dependent `/search_ajax.php` option lists, one request a second.
 *
 * Nothing is written when the release no longer fits the tables written by hand in
 * `src/services/vocabulary/`: the error names what to look up and change there.
 *
 * @example
 * // bun run build:snapshot
 * @module scripts/build-snapshot
 */

import { mkdir, writeFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { type RequestContext, requestContextService } from '@cyanheads/mcp-ts-core/utils';
import { releaseHost } from '@/mcp-server/shared/credits.js';
import { type CallBudget, startBudget } from '@/services/atlas/call-budget.js';
import { ATLAS_ORIGIN, atlasGet, disposeAtlasClient } from '@/services/atlas/http-client.js';
import { listCancers, survivalColumn } from '@/services/vocabulary/cancers.js';
import { readOptions, readSearchForm } from '@/services/vocabulary/page-readers.js';
import { readRelease } from '@/services/vocabulary/release-id.js';
import { encodeSnapshot } from '@/services/vocabulary/snapshot.js';
import { buildSnapshot } from '@/services/vocabulary/snapshot-builder.js';
import { listedNames } from '@/services/vocabulary/snapshot-names.js';
import { fetchHomePage, fetchTables } from '@/services/vocabulary/snapshot-sources.js';
import { LIVE_SOURCES } from '@/services/vocabulary/sources.js';
import type {
  BundledFieldSlot,
  MultiplexTissue,
  SearchField,
  Snapshot,
} from '@/services/vocabulary/types.js';

const ASSETS = new URL('../assets/', import.meta.url);

const BUDGET_MS = 10 * 60_000;

async function main(): Promise<void> {
  const context = requestContextService.createRequestContext({ operation: 'buildSnapshot' });
  using budget = startBudget(undefined, BUDGET_MS);

  const homeHtml = await fetchHomePage(budget, context);
  const tables = await fetchTables(budget, context);
  const form = readSearchForm(homeHtml);
  const release = readRelease(homeHtml);
  const counter = { requests: 3 };
  const tissues = await fetchMultiplexTissues(form, budget, context, counter);
  const dependentSlots = await fetchDependentOptions(form, budget, context, counter);
  const snapshot = buildSnapshot({
    homeHtml,
    ...tables,
    multiplex: { release, tissues },
    dependentOptions: { release, slots: dependentSlots },
  });

  const problems = [...findUnclassedNames(snapshot), ...findCohortMismatches(snapshot)];
  if (problems.length > 0) throw new Error(problems.join('\n'));

  const archive = compress(encodeSnapshot(snapshot));
  await mkdir(ASSETS, { recursive: true });
  await writeFile(new URL('snapshot.json.gz', ASSETS), archive);
  await writeFile(new URL('NOTICE.md', ASSETS), describeCredits(snapshot));
  report(snapshot, archive.byteLength, counter.requests);
}

// ── Search form AJAX options ────────────────────────────────────────────

/** Matches every choice in a slot, so it is not a named tissue or panel. */
const ANY = 'Any';

async function loadAjaxOptions(
  field: string,
  query: Readonly<Record<string, string>>,
  budget: CallBudget,
  context: RequestContext,
  counter: { requests: number },
  allowEmpty = false,
): Promise<string[]> {
  const search = Object.entries({ field, ...query })
    .map(([name, value]) => `${name}=${encodeURIComponent(value)}`)
    .join('&');
  const url = `${ATLAS_ORIGIN}/search_ajax.php?${search}`;
  counter.requests += 1;
  const { body } = await atlasGet(url, 'options', budget, context);
  const options = readOptions(body);
  if (!allowEmpty && options.length === 0) {
    throw new Error(`HPA's search form returned no options for ${field} (${search}).`);
  }
  return options;
}

/** The names the search form loads step by step: a panel's tissues, then each one's cell types. */
async function fetchMultiplexTissues(
  form: ReadonlyMap<string, SearchField>,
  budget: CallBudget,
  context: RequestContext,
  counter: { requests: number },
): Promise<MultiplexTissue[]> {
  const load = async (query: Readonly<Record<string, string>>): Promise<string[]> =>
    (await loadAjaxOptions('multiplex_tissue', query, budget, context, counter)).filter(
      (name) => name !== ANY,
    );

  const panels = listedNames(form, 'multiplex_tissue');
  if (panels.length === 0) throw new Error("HPA's search form lists no multiplex panel.");
  const found: MultiplexTissue[] = [];
  for (const panel of panels) {
    for (const tissue of await load({ input: 'multiplex_panel', term: panel })) {
      const cellTypes = await load({
        input: 'multiplex_tissue_select',
        term: tissue,
        parentField: 'multiplex_panel',
        parentValue: panel,
      });
      found.push({ panel, tissue, cellTypes });
    }
  }
  return found;
}

/** Fetches the dependent option lists for the six AJAX-backed search fields. */
async function fetchDependentOptions(
  form: ReadonlyMap<string, SearchField>,
  budget: CallBudget,
  context: RequestContext,
  counter: { requests: number },
): Promise<BundledFieldSlot[]> {
  const load = (
    field: string,
    query: Readonly<Record<string, string>>,
    allowEmpty = false,
  ): Promise<string[]> => loadAjaxOptions(field, query, budget, context, counter, allowEmpty);

  const firstSlotValues = (field: string, what: string): readonly string[] => {
    const values = form.get(field)?.slots[0]?.values ?? [];
    if (values.length === 0) throw new Error(`HPA's search form lists no ${what}.`);
    return values;
  };

  const slots: BundledFieldSlot[] = [];

  // 1. protein_class: main_class -> sub_class (empty response = class has no subclasses)
  const byClass = new Map<string, readonly string[]>();
  for (const mainClass of firstSlotValues('protein_class', 'protein_class')) {
    byClass.set(
      mainClass,
      await load('protein_class', { input: 'main_class', term: mainClass }, true),
    );
  }
  slots.push({ field: 'protein_class', slot: 1, dependent: { parents: [0], byParent: byClass } });

  // 2. normal_expression: normal_tissue -> normal_cell -> expression_normal
  const cellsByTissue = new Map<string, readonly string[]>();
  /** First tissue where each cell type appears, preferring a specific tissue over `Any`. */
  const tissueOfCell = new Map<string, string>();
  for (const tissue of firstSlotValues('normal_expression', 'normal_expression tissue')) {
    const cells = await load('normal_expression', { input: 'normal_tissue', term: tissue });
    cellsByTissue.set(tissue, cells);
    for (const cell of cells) {
      if (cell === ANY) {
        if (!tissueOfCell.has(ANY)) tissueOfCell.set(ANY, tissue);
      } else if (!tissueOfCell.has(cell) || tissueOfCell.get(cell) === ANY) {
        tissueOfCell.set(cell, tissue);
      }
    }
  }
  const levelsByCell = new Map<string, readonly string[]>();
  for (const [cell, tissue] of tissueOfCell) {
    levelsByCell.set(
      cell,
      await load('normal_expression', {
        input: 'normal_cell',
        term: cell,
        parentField: 'normal_tissue',
        parentValue: tissue,
      }),
    );
  }
  slots.push(
    { field: 'normal_expression', slot: 1, dependent: { parents: [0], byParent: cellsByTissue } },
    { field: 'normal_expression', slot: 2, dependent: { parents: [1], byParent: levelsByCell } },
  );

  // 3. ce_enriched: ce_tissue -> ce_cell -> ce_score (fixed across tissues/cells)
  const ceCellsByTissue = new Map<string, readonly string[]>();
  let ceSample: readonly [tissue: string, cell: string] | undefined;
  for (const tissue of firstSlotValues('ce_enriched', 'ce_enriched tissue')) {
    const cells = await load('ce_enriched', { input: 'ce_tissue', term: tissue });
    ceCellsByTissue.set(tissue, cells);
    if (!ceSample && cells[0]) ceSample = [tissue, cells[0]];
  }
  if (!ceSample) throw new Error("HPA's search form lists no ce_enriched cell type.");
  const scores = await load('ce_enriched', {
    input: 'ce_cell',
    term: ceSample[1],
    parentField: 'ce_tissue',
    parentValue: ceSample[0],
  });
  slots.push(
    { field: 'ce_enriched', slot: 1, dependent: { parents: [0], byParent: ceCellsByTissue } },
    { field: 'ce_enriched', slot: 2, values: scores },
  );

  // 4. st_niche_category: st_niche_category_region -> st_niche_category_niche -> st_niche_category_category
  const nichesByRegion = new Map<string, readonly string[]>();
  let nicheSample: readonly [region: string, niche: string] | undefined;
  for (const region of firstSlotValues('st_niche_category', 'st_niche_category region')) {
    const niches = await load('st_niche_category', {
      input: 'st_niche_category_region',
      term: region,
    });
    nichesByRegion.set(region, niches);
    const specificNiche = niches.find((niche) => niche !== ANY);
    if (!nicheSample && region !== ANY && specificNiche) nicheSample = [region, specificNiche];
  }
  if (!nicheSample) throw new Error("HPA's search form lists no st_niche_category niche.");
  const categories = await load('st_niche_category', {
    input: 'st_niche_category_niche',
    term: nicheSample[1],
    parentField: 'st_niche_category_region',
    parentValue: nicheSample[0],
  });
  slots.push(
    { field: 'st_niche_category', slot: 1, dependent: { parents: [0], byParent: nichesByRegion } },
    { field: 'st_niche_category', slot: 2, values: categories },
  );

  // 5 & 6. conservation_category & conservation_overlap: non-default runs (`Brain`); default (`Tissue`) comes from homeHtml
  for (const [fieldName, inputName, slotIndex] of [
    ['conservation_category', 'conservation_category_run', 1],
    ['conservation_overlap', 'conservation_overlap_run', 2],
  ] as const) {
    const extraRuns = (form.get(fieldName)?.slots[0]?.values ?? []).slice(1);
    if (extraRuns.length === 0) {
      throw new Error(`HPA's search form lists no dependent run for ${fieldName}.`);
    }
    const byRun = new Map<string, readonly string[]>();
    for (const run of extraRuns) {
      byRun.set(run, await load(fieldName, { input: inputName, term: run }));
    }
    slots.push({ field: fieldName, slot: slotIndex, dependent: { parents: [0], byParent: byRun } });
  }

  return slots;
}

// ── Checks against the tables written by hand ───────────────────────────

/** Names with a value but no class: a tissue HPA renamed or added is missing from its group. */
function findUnclassedNames({ names, valueColumns }: Snapshot): string[] {
  return LIVE_SOURCES.flatMap((source) => {
    if (source === 'tissue_protein_ihc') return []; // Staining has no classes.
    const unclassed = new Set(
      valueColumns[source].flatMap(({ name }) => (names.classes[source].find(name) ? [] : name)),
    );
    return unclassed.size > 0
      ? `No class of ${source} covers ${[...unclassed].join(', ')}. See class-groups.ts.`
      : [];
  });
}

const COHORT_COLUMN = /^prognostic_.+_\(validation\)$/;

/** Cancers whose `validated` flag says otherwise than the survival columns HPA has. */
function findCohortMismatches({ columns }: Snapshot): string[] {
  const labels = listCancers().flatMap(({ tcga }) => tcga);
  const flagged = new Set(
    labels.flatMap(({ label, validated }) =>
      validated ? survivalColumn(label, 'validation') : [],
    ),
  );
  const published = new Set([...columns.keys()].filter((column) => COHORT_COLUMN.test(column)));
  const wrong = [...flagged.symmetricDifference(published)].sort();
  return wrong.length > 0
    ? [`cancer-crosswalk.ts is wrong about the validation cohort of ${wrong.join(', ')}.`]
    : [];
}

// ── Output ──────────────────────────────────────────────────────────────

/** Place of the operating system in a gzip header, and its value for "unknown". */
const GZIP_SYSTEM_BYTE = 9;
const UNKNOWN_SYSTEM = 255;

/** The same text gives the same bytes on every system: zlib leaves the header's time at zero. */
function compress(text: string): Uint8Array {
  const archive = gzipSync(text, { level: 9 });
  archive[GZIP_SYSTEM_BYTE] = UNKNOWN_SYSTEM;
  return archive;
}

const describeCredits = ({ release, genes }: Snapshot): string => `# Data in this folder

\`snapshot.json.gz\` holds data from the Human Protein Atlas, release ${release.version} of ${release.date}: https://${releaseHost(release)}. It is licensed under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). The license of this server's code does not cover it.

**Citation:** Uhlén M et al. Tissue-based map of the human proteome. Science 2015. https://doi.org/10.1126/science.1260419

**Contents:** the symbol, synonyms, Ensembl ID, UniProt accessions, description, and antibody IDs of ${genes.size.toLocaleString('en-US')} genes; keywords; the columns of the atlas's search API; the fields of its search form with the values they accept, including dependent search-form option lists; and the names of its multiplex staining panels, tissues, and cell types.

**Changes:** these fields were selected from the atlas's pages, its search-form endpoints, and its file proteinatlas.tsv and encoded as JSON. The search fields this server does not support were left out.

**UniProt:** the accessions and keywords come from UniProt (https://www.uniprot.org), licensed under CC BY 4.0.

\`scripts/build-snapshot.ts\` in the server's repository writes both files.
`;

function report(
  { release, genes, columns, fields, names, multiplexTissues }: Snapshot,
  bytes: number,
  requests: number,
) {
  const headers = [...columns.values()].reduce((sum, list) => sum + list.length, 0);
  const dependentSlots = [...fields.values()].reduce(
    (sum, { slots }) => sum + slots.filter((slot) => slot.dependent || slot.fromBundled).length,
    0,
  );
  console.log(
    [
      `Release ${release.version} of ${release.date}, ${bytes.toLocaleString('en-US')} bytes (${requests} requests).`,
      `${genes.size} genes`,
      `${headers} columns behind ${columns.size} specifiers`,
      `${fields.size} search fields (${dependentSlots} dependent/bundled slots)`,
      `${names.keywords.disease.entries.length} disease, ${names.keywords.biological_process.entries.length} process, and ${names.keywords.molecular_function.entries.length} function keywords`,
      `${multiplexTissues.length} multiplex tissues`,
    ].join('\n'),
  );
}

try {
  await main();
} finally {
  disposeAtlasClient();
}
