/**
 * @fileoverview What a failed load means: how it is worded for the caller, and
 * when the file is tried again.
 * @module services/index/load-failure
 */

import { JsonRpcErrorCode, McpError, serviceUnavailable } from '@cyanheads/mcp-ts-core/errors';
import { FileRefused } from './file-refused.js';
import { errorCode } from './sqlite.js';
import type { IndexFile } from './types.js';

/** A refused file would arrive the same again. */
const REFUSED_WAIT_MS = 6 * 3_600_000;
const FIRST_WAIT_MS = 60_000;
const LONGEST_WAIT_MS = 30 * 60_000;

/** @param failures How many loads in a row have failed, this one included. */
export const waitAfter = (error: unknown, failures: number): number =>
  error instanceof FileRefused
    ? REFUSED_WAIT_MS
    : Math.min(FIRST_WAIT_MS * 2 ** (failures - 1), LONGEST_WAIT_MS);

const TOO_SLOW = 'The download did not finish in time.';

/** By the reason the atlas client gives. */
const UPSTREAM_CAUSES = new Map<unknown, string>([
  ['deadline_exceeded', TOO_SLOW],
  ['upstream_busy', 'The Human Protein Atlas is limiting requests.'],
  ['upstream_changed', 'The Human Protein Atlas no longer serves this file as it did before.'],
  ['upstream_unavailable', 'The Human Protein Atlas did not send the file.'],
]);

/** One sentence for `data_status`, without a path or an address. The log has the error itself. */
export function describeFailure(error: unknown): string {
  if (error instanceof FileRefused) return error.message;
  if (error instanceof McpError) {
    const cause = UPSTREAM_CAUSES.get(error.data?.reason);
    if (cause) return cause;
    // The framework names no path in it: SQLite is missing, or Bun is too old for it.
    if (error.code === JsonRpcErrorCode.ConfigurationError) return error.message;
  }
  if (error instanceof Error && error.name === 'TimeoutError') return TOO_SLOW;
  const code = errorCode(error);
  return code
    ? `The database could not be written or opened (${code}).`
    : 'The load failed unexpectedly. The server log has the details.';
}

/** Said when a load is still running, so a repeated call finds it further along or done. */
const LOADING_WAIT_SECONDS = 10;

export const stillLoading = (file: IndexFile): McpError =>
  serviceUnavailable(
    `The data file ${file} is still loading. Repeat the call in ${LOADING_WAIT_SECONDS} seconds.`,
    { reason: 'data_loading', file, retryAfter: LOADING_WAIT_SECONDS },
  );

/** @param retryAt Epoch milliseconds. */
export function loadFailed(file: IndexFile, cause: string, retryAt: number): McpError {
  const retryAfter = Math.max(1, Math.ceil((retryAt - Date.now()) / 1000));
  return serviceUnavailable(
    `The data file ${file} could not be loaded. ${cause} Repeat the call in ${retryAfter} seconds.`,
    { reason: 'data_load_failed', file, retryAfter },
  );
}
