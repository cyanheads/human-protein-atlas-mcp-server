/**
 * @fileoverview Where a release's files are kept, and the removal of what
 * earlier releases and interrupted loads left behind.
 * @module services/index/index-folder
 */

import { readdir, rm, rmdir, stat, utimes } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { getServerConfig } from '@/config/server-config.js';
import { parseReleaseKey, releaseKey } from '@/services/vocabulary/release-id.js';
import type { ReleaseId } from '@/services/vocabulary/types.js';
import { LAYOUT_VERSION } from './index-file.js';
import { INDEX_FILES } from './types.js';

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/** Names this server gives a finished file, and the same file while it is being written. */
const FINISHED = `(?:(?:${INDEX_FILES.join('|')})\\.db|snapshot\\.json\\.gz)`;
const FINISHED_FILE = new RegExp(`^${FINISHED}$`);
const PARTIAL_FILE = new RegExp(`^${FINISHED}\\.partial-[0-9a-f-]{36}(?:-journal|-shm|-wal)?$`);

/** Such as `<index folder>/v1/26.0_2026-11-11`. */
export const releaseFolder = (release: ReleaseId): string =>
  join(getServerConfig().indexDir, `v${LAYOUT_VERSION}`, releaseKey(release));

/** Marks a release folder as in use, so that no other process removes it for a day. */
export async function markInUse(folder: string): Promise<void> {
  const now = new Date();
  // A read-only folder can't be marked, and nothing there can be removed either.
  await utimes(folder, now, now).catch(() => undefined);
}

/**
 * Removes the folders of other releases that nothing used for a day, and files
 * left half written for an hour. Only names this server writes are touched, so
 * a folder holding anything else stays, with the rest of its files.
 *
 * @param current The folder in use.
 */
export async function removeLeftovers(current: string): Promise<void> {
  const root = dirname(current);
  for (const entry of await readdir(root, { withFileTypes: true })) {
    if (!entry.isDirectory() || !parseReleaseKey(entry.name)) continue;
    const folder = join(root, entry.name);
    const abandoned = folder !== current && (await ageOf(folder)) > DAY_MS;
    for (const name of await readdir(folder)) {
      const path = join(folder, name);
      const unfinished = PARTIAL_FILE.test(name);
      if (abandoned ? unfinished || FINISHED_FILE.test(name) : unfinished && (await isStale(path)))
        await rm(path, { force: true });
    }
    // Refused while anything is left in it.
    if (abandoned) await rmdir(folder).catch(() => undefined);
  }
}

const ageOf = async (path: string) => Date.now() - (await stat(path)).mtimeMs;
const isStale = async (path: string) => (await ageOf(path)) > HOUR_MS;
