/**
 * @fileoverview The error for a downloaded file that isn't what it should be.
 * @module services/index/file-refused
 */

/**
 * A complete download that failed a check. The same address would answer with the
 * same bytes, so a refused file is left alone for hours, not minutes. The message
 * is shown in `data_status`: it names no path and no address.
 */
export class FileRefused extends Error {
  override readonly name = 'FileRefused';
}
