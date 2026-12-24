/**
 * @fileoverview The snapshot that ships with the package, for tests that need every
 * gene and every name. Reading it takes about 0.2 s; `TEST_SNAPSHOT` is the small one.
 * @module tests/helpers/bundled-snapshot
 */

import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { decodeSnapshot } from '@/services/vocabulary/snapshot.js';
import type { Snapshot } from '@/services/vocabulary/types.js';

/** Its stored form, as text. */
export const BUNDLED_JSON = gunzipSync(
  readFileSync(new URL('../../assets/snapshot.json.gz', import.meta.url)),
).toString('utf8');

/** All of release 26.0. */
export const BUNDLED_SNAPSHOT: Snapshot = await decodeSnapshot(BUNDLED_JSON, 'bundled');
