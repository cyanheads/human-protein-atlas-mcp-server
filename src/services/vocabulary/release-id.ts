/**
 * @fileoverview The name of an HPA release: read from the home page, compared, and
 * written as a key.
 * @module services/vocabulary/release-id
 */

import { z } from '@cyanheads/mcp-ts-core';
import type { ReleaseId } from './types.js';

/** Both parts end up in folder names, so nothing but digits, dots, and dashes passes. */
export const ReleaseIdSchema = z.object({
  version: z.string().regex(/^\d{1,4}(?:\.\d{1,4}){1,2}$/),
  date: z.iso.date(),
});

const RELEASE_KEY = /^([\d.]+)_([\d-]+)$/;

/** The release as an ID for keys and folders, such as `26.0_2026-11-11`. */
export const releaseKey = ({ version, date }: ReleaseId): string => `${version}_${date}`;

/** The release a key names, or undefined for any other text. */
export function parseReleaseKey(key: string): ReleaseId | undefined {
  const [, version, date] = RELEASE_KEY.exec(key) ?? [];
  return ReleaseIdSchema.safeParse({ version, date }).data;
}

export const sameRelease = (a: ReleaseId, b: ReleaseId): boolean =>
  a.version === b.version && a.date === b.date;

/** Newest first, by date, then by version number. */
export const byNewest = (a: ReleaseId, b: ReleaseId): number =>
  b.date.localeCompare(a.date) ||
  b.version.localeCompare(a.version, 'en', { numeric: true, sensitivity: 'base' });

const LINKED_DATA = '<script type="application/ld+json">';

const LinkedDataSchema = z.object({ version: z.string(), dateModified: z.string() });

/**
 * Reads the release from the linked data of HPA's home page.
 *
 * @throws {Error} when the page states none.
 */
export function readRelease(homeHtml: string): ReleaseId {
  const start = homeHtml.indexOf(LINKED_DATA);
  const end = homeHtml.indexOf('</script>', start);
  if (start !== -1 && end !== -1) {
    const stated = LinkedDataSchema.safeParse(
      parseJson(homeHtml.slice(start + LINKED_DATA.length, end)),
    ).data;
    const release = ReleaseIdSchema.safeParse({
      version: stated?.version,
      date: stated?.dateModified,
    }).data;
    if (release) return release;
  }
  throw new Error("HPA's home page does not state its release the way it did.");
}

const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return;
  }
};
