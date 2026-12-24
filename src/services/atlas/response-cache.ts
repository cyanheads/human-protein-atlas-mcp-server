/**
 * @fileoverview In-memory results by release, with identical loads in flight shared.
 * @module services/atlas/response-cache
 */

import { releaseKey } from '@/services/vocabulary/release-id.js';
import type { RequestScope } from '@/services/vocabulary/types.js';
import type { CallBudget } from './call-budget.js';
import { shareLoad } from './shared-loads.js';
import type { Sized } from './types.js';

/** Results, least recently used out first. */
class ResultStore {
  readonly #entries = new Map<string, Sized<unknown>>();
  readonly #maxBytes: number;
  readonly #maxEntries: number;
  #bytes = 0;

  constructor(maxEntries: number, maxBytes: number) {
    this.#maxEntries = maxEntries;
    this.#maxBytes = maxBytes;
  }

  get(key: string): Sized<unknown> | undefined {
    const entry = this.#entries.get(key);
    if (entry) {
      // A map keeps insertion order, so putting it back makes it the newest.
      this.#entries.delete(key);
      this.#entries.set(key, entry);
    }
    return entry;
  }

  set(key: string, entry: Sized<unknown>): void {
    this.#remove(key);
    this.#entries.set(key, entry);
    this.#bytes += entry.bytes;
    for (const oldest of this.#entries.keys()) {
      if (this.#entries.size <= this.#maxEntries && this.#bytes <= this.#maxBytes) break;
      this.#remove(oldest);
    }
  }

  #remove(key: string): void {
    const entry = this.#entries.get(key);
    if (!entry) return;
    this.#entries.delete(key);
    this.#bytes -= entry.bytes;
  }
}

const STORES = {
  /** Parsed records, a fraction of the size of their XML, so only their number is limited. */
  gene_records: new ResultStore(20, Number.POSITIVE_INFINITY),
  /** Search rows and counts, sized by their body text. Holds the largest answer accepted. */
  responses: new ResultStore(200, 80_000_000),
};

export interface CacheOptions {
  /** Finishes the load even when every caller has left, within 120 s. */
  readonly lasting?: boolean;
  readonly store?: keyof typeof STORES;
}

/**
 * The value kept under a key for the scope's release, loaded when there is none.
 * The load runs on a budget of its own; the caller waits no longer than
 * `scope.budget`. A failed load isn't kept.
 *
 * @param key Stands for one type of value, within a release.
 */
export async function cached<T>(
  scope: RequestScope,
  key: string,
  load: (budget: CallBudget) => Promise<Sized<T>>,
  { lasting = false, store = 'responses' }: CacheOptions = {},
): Promise<T> {
  const releasedKey = `${releaseKey(scope.release)} ${key}`;
  const kept = STORES[store].get(releasedKey);
  if (kept) return kept.value as T;
  return await shareLoad(
    releasedKey,
    scope.budget.signal,
    async (budget) => {
      const loaded = await load(budget);
      STORES[store].set(releasedKey, loaded);
      return loaded.value;
    },
    lasting,
  );
}
