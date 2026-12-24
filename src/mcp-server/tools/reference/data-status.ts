/**
 * @fileoverview The release and the data files in use. Reading it loads nothing.
 * @module mcp-server/tools/reference/data-status
 */

import { given } from '@/services/atlas/record-xml.js';
import { getIndexStatus } from '@/services/index/index-store.js';
import { getReleaseStatus } from '@/services/vocabulary/release.js';
import type { DataStatus } from './reference-output.js';

const asIso = (time: number | undefined): string | undefined =>
  time === undefined ? undefined : new Date(time).toISOString();

/** Call it inside `withRelease`. */
export function readDataStatus(): DataStatus {
  const { checkedAt, origin, release } = getReleaseStatus();
  const { files, storage } = getIndexStatus();
  return {
    release: release.version,
    release_date: release.date,
    ...given({ checked_at: asIso(checkedAt) }),
    snapshot: origin,
    storage,
    files: files.map((file) => ({
      file: file.file,
      used_by: [...file.usedBy],
      state: file.state,
      ...given({
        rows: file.rows,
        file_date: file.fileDate,
        bytes_done: file.bytesDone,
        bytes_total: file.bytesTotal,
        last_error: file.lastError,
        retry_at: asIso(file.retryAt),
      }),
    })),
  };
}
