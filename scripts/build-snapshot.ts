#!/usr/bin/env bun
/**
 * @fileoverview Writes the snapshot that ships with the package,
 * `assets/snapshot.json.gz`, and its credits, `assets/NOTICE.md`, from the release
 * the Human Protein Atlas serves now. It sends about 25 requests, one a second.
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
import type { MultiplexTissue, Snapshot } from '@/services/vocabulary/types.js';

const ASSETS = new URL('../assets/', import.meta.url);

const BUDGET_MS = 5 * 60_000;

async function main(): Promise<void> {
  const context = requestContextService.createRequestContext({ operation: 'buildSnapshot' });
  using budget = startBudget(undefined, BUDGET_MS);

  const homeHtml = await fetchHomePage(budget, context);
  const tables = await fetchTables(budget, context);
  const tissues = await fetchMultiplexTissues(homeHtml, budget, context);
  const snapshot = buildSnapshot({
    homeHtml,
    ...tables,
    multiplex: { release: readRelease(homeHtml), tissues },
  });

  const problems = [...findUnclassedNames(snapshot), ...findCohortMismatches(snapshot)];
  if (problems.length > 0) throw new Error(problems.join('\n'));

  const archive = compress(encodeSnapshot(snapshot));
  await mkdir(ASSETS, { recursive: true });
  await writeFile(new URL('snapshot.json.gz', ASSETS), archive);
  await writeFile(new URL('NOTICE.md', ASSETS), describeCredits(snapshot));
  report(snapshot, archive.byteLength);
}

// ── Multiplex names ─────────────────────────────────────────────────────

/** Matches every panel, tissue, or cell type, so it is no name. */
const ANY = 'Any';

/** The names the search form loads step by step: a panel's tissues, then each one's cell types. */
async function fetchMultiplexTissues(
  homeHtml: string,
  budget: CallBudget,
  context: RequestContext,
): Promise<MultiplexTissue[]> {
  const load = async (query: Readonly<Record<string, string>>): Promise<string[]> => {
    const search = Object.entries({ field: 'multiplex_tissue', ...query })
      .map(([name, value]) => `${name}=${encodeURIComponent(value)}`)
      .join('&');
    const url = `${ATLAS_ORIGIN}/search_ajax.php?${search}`;
    const { body } = await atlasGet(url, 'options', budget, context);
    return readOptions(body).filter((name) => name !== ANY);
  };

  const panels = listedNames(readSearchForm(homeHtml), 'multiplex_tissue');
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

**Contents:** the symbol, synonyms, Ensembl ID, UniProt accessions, description, and antibody IDs of ${genes.size.toLocaleString('en-US')} genes; keywords; the columns of the atlas's search API; the fields of its search form with the values they accept; and the names of its multiplex staining panels, tissues, and cell types.

**Changes:** these fields were selected from the atlas's pages and its file proteinatlas.tsv and encoded as JSON. The search fields this server does not support were left out.

**UniProt:** the accessions and keywords come from UniProt (https://www.uniprot.org), licensed under CC BY 4.0.

\`scripts/build-snapshot.ts\` in the server's repository writes both files.
`;

function report(
  { release, genes, columns, fields, names, multiplexTissues }: Snapshot,
  bytes: number,
) {
  const headers = [...columns.values()].reduce((sum, list) => sum + list.length, 0);
  console.log(
    [
      `Release ${release.version} of ${release.date}, ${bytes.toLocaleString('en-US')} bytes.`,
      `${genes.size} genes`,
      `${headers} columns behind ${columns.size} specifiers`,
      `${fields.size} search fields`,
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
