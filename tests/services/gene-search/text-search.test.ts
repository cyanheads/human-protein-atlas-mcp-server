/**
 * @fileoverview Tests for finding genes by their words, and for how well each one fits.
 * @module tests/services/gene-search/text-search.test
 */

import { describe, expect, it } from 'vitest';
import { searchText } from '@/services/gene-search/text-search.js';
import type { GeneEntry, Snapshot } from '@/services/vocabulary/types.js';
import { BUNDLED_SNAPSHOT } from '../../helpers/bundled-snapshot.js';
import { TEST_SNAPSHOT } from '../../helpers/request-scope.js';

/** A snapshot of these genes alone, whose symbols are also their IDs. */
function snapshotOf(
  ...genes: readonly (Partial<GeneEntry> & Pick<GeneEntry, 'symbol'>)[]
): Snapshot {
  const entries = genes.map(({ symbol, ...rest }): [string, GeneEntry] => [
    symbol,
    {
      ensemblId: symbol,
      symbol,
      antibodies: [],
      description: '',
      synonyms: [],
      uniprot: [],
      ...rest,
    },
  ]);
  return { ...TEST_SNAPSHOT, genes: new Map(entries) };
}

const found = (snapshot: Snapshot, query: string) =>
  Object.fromEntries(searchText(snapshot, query));

describe('a gene fits a query', () => {
  it('best by its symbol, then by a synonym, its description, and parts of them', () => {
    const snapshot = snapshotOf(
      { symbol: 'WNT' },
      { symbol: 'A', synonyms: ['x', 'WNT'] },
      { symbol: 'B', description: 'Wnt' },
      { symbol: 'WNT5A' },
      { symbol: 'C', synonyms: ['WNT-like'] },
      { symbol: 'D', description: 'Inhibitor of Wnt signaling' },
      { symbol: 'E', description: 'Anti-Hedgehog' },
      { symbol: 'SWNT', description: 'Reswnt' },
    );
    expect(found(snapshot, 'wnt')).toEqual({ WNT: 0, A: 1, B: 2, WNT5A: 3, C: 4, D: 5 });
  });

  it('when every word begins one of its own, wherever each stands', () => {
    const snapshot = snapshotOf(
      { symbol: 'TNNI3', description: 'Troponin I3, cardiac type' },
      { symbol: 'TNNT1', description: 'Troponin T1, slow skeletal type' },
    );
    expect(found(snapshot, 'cardiac tropo')).toEqual({ TNNI3: 5 });
    expect(found(snapshot, 'TNNI3 cardiac')).toEqual({ TNNI3: 5 });
    expect(found(snapshot, 'cardiac skeletal')).toEqual({});
  });

  it('in the plural by its singular, unless the word is too short to be one', () => {
    const snapshot = snapshotOf(
      { symbol: 'A', description: 'Tyrosine kinase' },
      { symbol: 'B', description: 'Kinases of a kind' },
      { symbol: 'C', description: 'Ra factor' },
    );
    expect(found(snapshot, 'kinases')).toEqual({ A: 5, B: 5 });
    expect(found(snapshot, 'ras')).toEqual({});
  });

  it('by a name with its hyphen, without it, or with a space', () => {
    const snapshot = snapshotOf({ symbol: 'CD274', synonyms: ['PD-L1', 'B7-H1'] });
    for (const query of ['PD-L1', 'pdl1', 'pd l1', 'PD–L1', '(PD-L1)']) {
      expect(found(snapshot, query), query).toEqual({ CD274: 1 });
    }
    expect(found(snapshot, 'l1')).toEqual({ CD274: 4 });
  });

  it('not at all when the query has no letter or digit', () => {
    for (const query of ['—', '“”', '...']) {
      expect(searchText(BUNDLED_SNAPSHOT, query).size, query).toBe(0);
    }
  });
});
