/**
 * @fileoverview Downloads one page of chosen pictures. A picture that HPA doesn't
 * have, or doesn't send, costs only itself.
 * @module mcp-server/tools/images/read-page
 */

import { settleParts } from '@/mcp-server/shared/settle-parts.js';
import type { ChosenPicture } from '@/services/atlas/picture-selection.js';
import { fetchPicture } from '@/services/atlas/pictures.js';
import type { PictureResult, PictureSize } from '@/services/atlas/types.js';
import type { RequestScope } from '@/services/vocabulary/types.js';

export interface ServedPicture extends ChosenPicture {
  readonly file: Extract<PictureResult, { kind: 'served' }>;
}

export interface MissingPicture extends ChosenPicture {
  /** From HPA's answer, such as `missing`, or from a failed request, such as `upstream_busy`. */
  readonly reason: string;
  /** Inputs that ask for this picture again. Undefined when HPA has no such file. */
  readonly retryWith?: { limit?: 1; offset: number; size?: 'full' };
  /** The address that gave no picture. */
  readonly url: string;
}

export interface PicturePage {
  /** The page's one picture has no medium copy, so the full one was served. */
  readonly isFullInstead: boolean;
  readonly served: readonly ServedPicture[];
  readonly unavailable: readonly MissingPicture[];
}

/**
 * @param offset Position of the page's first picture among all that were chosen.
 * @throws {McpError} the first failure when no picture could be asked for.
 */
export async function readPage(
  scope: RequestScope,
  page: readonly ChosenPicture[],
  size: PictureSize,
  offset: number,
): Promise<PicturePage> {
  const mayServeFull = page.length === 1;
  let isFullInstead = false;
  const { done, failed } = await settleParts(scope, page, async ({ channel, picture }) => {
    const result = await fetchPicture(scope, picture, size, channel);
    if (result.kind === 'served' || result.reason !== 'no_medium_copy' || !mayServeFull) {
      return result;
    }
    isFullInstead = true;
    return await fetchPicture(scope, picture, 'full', channel);
  });

  const failures = new Map(failed.map(({ part, reason }) => [part, reason]));
  const served: ServedPicture[] = [];
  const unavailable: MissingPicture[] = [];
  for (const [index, chosen] of page.entries()) {
    const position = offset + index;
    const failure = failures.get(chosen);
    const result = done.get(chosen);
    if (failure !== undefined) {
      unavailable.push({
        ...chosen,
        reason: failure,
        url: chosen.channel?.url ?? chosen.picture.url,
        retryWith: { offset: position, limit: 1 },
      });
    } else if (result?.kind === 'served') {
      served.push({ ...chosen, file: result });
    } else if (result) {
      const { reason, url } = result;
      unavailable.push({
        ...chosen,
        reason,
        url,
        ...(reason === 'no_medium_copy' && { retryWith: { size: 'full', offset: position } }),
      });
    }
  }
  return { isFullInstead: isFullInstead && served.length > 0, served, unavailable };
}
