/**
 * @fileoverview Downloads one picture listed in a gene record.
 * @module services/atlas/pictures
 */

import type { RequestScope } from '@/services/vocabulary/types.js';
import { pictureType } from './body-readers.js';
import { NoPicture } from './failures.js';
import { ATLAS_ORIGIN, atlasGet } from './http-client.js';
import type { ChannelFile, PictureKind, PictureRef, PictureResult, PictureSize } from './types.js';

/** Where HPA keeps every kind of picture but blots, which are on its main host. */
const PICTURE_ORIGIN = 'https://images.proteinatlas.org';

/** Kinds with a `_medium` copy beside each whole picture. Crops are small already. */
const HAS_MEDIUM_COPIES: ReadonlySet<PictureKind> = new Set(['tissue', 'cancer', 'cell']);

/**
 * Downloads a picture, or one color of it. A picture HPA doesn't have is a result,
 * so that the others of a page can still be shown; an outage is thrown.
 *
 * @param size `medium` gives the full copy of a picture that never has a medium one.
 * @param channelFile One of the picture's own `channelFiles`, to show that color
 *   alone. It is a whole picture even when `picture` is a crop.
 * @throws {McpError} `upstream_unavailable`, `upstream_busy`, `upstream_changed`, or `deadline_exceeded`.
 */
export async function fetchPicture(
  scope: RequestScope,
  picture: PictureRef,
  size: PictureSize,
  channelFile?: ChannelFile,
): Promise<PictureResult> {
  const fullUrl = channelFile?.url ?? picture.url;
  const origin = picture.kind === 'western_blot' ? ATLAS_ORIGIN : PICTURE_ORIGIN;
  if (URL.parse(fullUrl)?.origin !== origin) {
    return { kind: 'unavailable', reason: 'other_host', url: fullUrl };
  }

  const isWhole = channelFile !== undefined || picture.view === 'whole';
  const isMedium = size === 'medium' && isWhole && HAS_MEDIUM_COPIES.has(picture.kind);
  const url = isMedium ? fullUrl.replace(/(?=\.\w+$)/, '_medium') : fullUrl;
  try {
    const { body } = await atlasGet(url, 'picture', scope.budget, scope.ctx);
    const mimeType = pictureType(body);
    if (!mimeType) return { kind: 'unavailable', reason: 'not_an_image', url };
    return { kind: 'served', bytes: body, mimeType, size: isMedium ? 'medium' : 'full', url };
  } catch (error) {
    if (!(error instanceof NoPicture)) throw error;
    const reason = isMedium && error.reason === 'missing' ? 'no_medium_copy' : error.reason;
    return { kind: 'unavailable', reason, url };
  }
}
