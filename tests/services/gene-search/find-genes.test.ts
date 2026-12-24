/**
 * @fileoverview Tests for how a gene list and a value limit are read: gene by gene, or
 * with every other gene in one search.
 * @module tests/services/gene-search/find-genes.test
 */

import { beforeEach, describe, expect, it } from 'vitest';
import type { GeneEntry } from '@/services/vocabulary/types.js';
import { settle } from '../../helpers/clock.js';
import { importFresh, readSearch, SEARCH_URL, useFakeAtlas } from '../../helpers/fake-atlas.js';
import { createScope } from '../../helpers/request-scope.js';

const LIVER = 'Tissue RNA - liver [nTPM]';

const atlas = useFakeAtlas();
let findGenes: typeof import('@/services/gene-search/find-genes.js').findGenes;
let planSearch: typeof import('@/services/gene-search/plan-search.js').planSearch;

beforeEach(async () => {
  ({ findGenes } = await importFresh(() => import('@/services/gene-search/find-genes.js')));
  ({ planSearch } = await import('@/services/gene-search/plan-search.js'));
});

const idOf = (index: number) => `ENSG${String(index).padStart(11, '0')}`;

/** Genes G1, G2, and so on, of which HPA has as much RNA in liver as their number. */
const genes = new Map(
  Array.from({ length: 2100 }, (_, index): [string, GeneEntry] => {
    const ensemblId = idOf(index + 1);
    const symbol = `G${index + 1}`;
    return [
      ensemblId,
      { ensemblId, symbol, antibodies: [], description: '', synonyms: [], uniprot: [] },
    ];
  }),
);

/** Answers with a row for each gene asked for, or for every gene. */
const answersAll = () =>
  atlas.on(SEARCH_URL, ({ url }) => {
    const { genes: asked, search } = readSearch(url);
    const ids = search === '' ? [...genes.keys()] : asked;
    return Response.json(ids.map((id) => ({ Ensembl: id, [LIVER]: String(Number(id.slice(4))) })));
  });

async function find(count: number, min: number) {
  const scope = createScope({ snapshot: { genes } });
  const search = planSearch(scope.snapshot, {
    filters: {},
    geneIds: [...genes.keys()].slice(0, count),
    limits: [{ source: 'tissue_rna', name: 'liver', min }],
    query: undefined,
    sort: undefined,
  });
  const found = await settle(findGenes(scope, search));
  return found.genes.map(({ symbol }) => symbol);
}

describe('a list with a value limit', () => {
  it('of 2,000 genes is read by ID, 400 at a time', async () => {
    answersAll();
    expect(await find(2000, 1999)).toEqual(['G2000', 'G1999']);
    expect(atlas.urls.map((url) => readSearch(url).genes.length)).toEqual([
      400, 400, 400, 400, 400,
    ]);
  });

  it('of 2,001 is read with every gene, and keeps to the list', async () => {
    answersAll();
    // G2002 and later pass the limit too, and were not asked for.
    expect(await find(2001, 1999)).toEqual(['G2001', 'G2000', 'G1999']);
    expect(atlas.urls.map((url) => readSearch(url).search)).toEqual(['']);
  });
});
