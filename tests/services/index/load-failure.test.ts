/**
 * @fileoverview Tests for how a failed load is worded, and for what a driver's or the
 * system's error means.
 * @module tests/services/index/load-failure.test
 */

import {
  configurationError,
  databaseError,
  JsonRpcErrorCode,
  serviceUnavailable,
  timeout,
} from '@cyanheads/mcp-ts-core/errors';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FileRefused } from '@/services/index/file-refused.js';
import {
  describeFailure,
  loadFailed,
  stillLoading,
  waitAfter,
} from '@/services/index/load-failure.js';
import {
  errorCode,
  isDamage,
  isRepeatedKey,
  isStorageFailure,
  watchForDamage,
} from '@/services/index/sqlite.js';

const withCode = (code: string, message = 'open /Users/someone/index/v1/x.db'): Error =>
  Object.assign(new Error(message), { code });

const MINUTE = 60_000;

describe('the wait after a failure', () => {
  it('doubles from a minute to half an hour', () => {
    const waits = [1, 2, 3, 4, 5, 6, 7, 50].map((failures) =>
      waitAfter(new Error('The connection failed.'), failures),
    );
    expect(waits).toEqual([1, 2, 4, 8, 16, 30, 30, 30].map((minutes) => minutes * MINUTE));
  });

  it('is six hours for a file that was refused, the first time and later', () => {
    const refused = new FileRefused('The archive is cut off or damaged.');
    expect(waitAfter(refused, 1)).toBe(6 * 60 * MINUTE);
    expect(waitAfter(refused, 9)).toBe(6 * 60 * MINUTE);
  });
});

describe('the cause of a failure', () => {
  const said = 'The load failed unexpectedly. The server log has the details.';
  it.each<[unknown, string]>([
    [new FileRefused('The file has 3 rows.'), 'The file has 3 rows.'],
    [
      serviceUnavailable('HTTP 503 from https://www.proteinatlas.org/x', {
        reason: 'upstream_unavailable',
      }),
      'The Human Protein Atlas did not send the file.',
    ],
    [
      serviceUnavailable('HTTP 429', { reason: 'upstream_busy' }),
      'The Human Protein Atlas is limiting requests.',
    ],
    [
      serviceUnavailable('HTTP 404', { reason: 'upstream_changed' }),
      'The Human Protein Atlas no longer serves this file as it did before.',
    ],
    [timeout('Too slow.', { reason: 'deadline_exceeded' }), 'The download did not finish in time.'],
    [
      new DOMException('The time for this call is used up.', 'TimeoutError'),
      'The download did not finish in time.',
    ],
    [
      configurationError('Install better-sqlite3 to use the index.'),
      'Install better-sqlite3 to use the index.',
    ],
    [withCode('SQLITE_FULL'), 'The database could not be written or opened (SQLITE_FULL).'],
    [
      databaseError('Failed to open "x.db".', undefined, { cause: withCode('EACCES') }),
      'The database could not be written or opened (EACCES).',
    ],
    [new TypeError("undefined is not an object (at '/srv/index.js')"), said],
    [serviceUnavailable('See https://www.proteinatlas.org/', { reason: 'new_reason' }), said],
    ['a string', said],
    [undefined, said],
  ])('of %s names no path and no address', (error, cause) => {
    expect(describeFailure(error)).toBe(cause);
    expect(cause).not.toMatch(/\/|https?:/);
  });
});

describe('what the caller is told', () => {
  beforeEach(() => void vi.useFakeTimers({ now: Date.parse('2026-12-01T00:00:00Z') }));
  afterEach(() => void vi.useRealTimers());

  it('while a file loads', () => {
    const error = stillLoading('cancer_data');
    expect(error.code).toBe(JsonRpcErrorCode.ServiceUnavailable);
    expect(error.message).toBe(
      'The data file cancer_data is still loading. Repeat the call in 10 seconds.',
    );
    expect(error.data).toEqual({ reason: 'data_loading', file: 'cancer_data', retryAfter: 10 });
  });

  it.each([
    [90_000, 90],
    [89_001, 90],
    [21_600_000, 21_600],
    [1, 1],
    [0, 1],
    [-5000, 1],
  ])('after a failure that is tried again in %i ms', (waitMs, retryAfter) => {
    const error = loadFailed(
      'cancer_data',
      'The download did not finish in time.',
      Date.now() + waitMs,
    );
    expect(error.code).toBe(JsonRpcErrorCode.ServiceUnavailable);
    expect(error.message).toBe(
      `The data file cancer_data could not be loaded. The download did not finish in time. Repeat the call in ${retryAfter} seconds.`,
    );
    expect(error.data).toEqual({ reason: 'data_load_failed', file: 'cancer_data', retryAfter });
  });
});

describe("a driver's error", () => {
  it('is found below the ones that wrap it', () => {
    const wrapped = new Error('Outer.', {
      cause: new Error('Inner.', { cause: withCode('EROFS') }),
    });
    expect(errorCode(wrapped)).toBe('EROFS');
    expect(errorCode(serviceUnavailable('No code of a driver.'))).toBeUndefined();
    expect(errorCode('EROFS')).toBeUndefined();
  });

  it.each<[kind: string, is: (error: unknown) => boolean, yes: string[], no: string[]]>([
    [
      'a folder that cannot take the file',
      isStorageFailure,
      [
        'EACCES',
        'EDQUOT',
        'ENOSPC',
        'ENOTDIR',
        'EPERM',
        'EROFS',
        'SQLITE_CANTOPEN',
        'SQLITE_FULL',
        'SQLITE_IOERR_WRITE',
        'SQLITE_READONLY',
      ],
      ['SQLITE_CORRUPT', 'SQLITE_CONSTRAINT_PRIMARYKEY', 'SQLITE_ERROR', 'ERR_INVALID_ARG_TYPE'],
    ],
    [
      'a broken file',
      isDamage,
      ['SQLITE_CORRUPT', 'SQLITE_CORRUPT_INDEX', 'SQLITE_NOTADB'],
      ['SQLITE_ERROR', 'SQLITE_BUSY', 'SQLITE_IOERR_READ', 'EACCES'],
    ],
    [
      'a key that is there twice',
      isRepeatedKey,
      ['SQLITE_CONSTRAINT', 'SQLITE_CONSTRAINT_PRIMARYKEY'],
      ['SQLITE_ERROR', 'SQLITE_FULL'],
    ],
  ])('can mean %s', (_kind, is, yes, no) => {
    expect(yes.filter((code) => !is(withCode(code)))).toEqual([]);
    expect(no.filter((code) => is(withCode(code)))).toEqual([]);
    expect(is(new Error('Something else.'))).toBe(false);
  });
});

describe('a watched file', () => {
  /** A file whose every read ends in this error. */
  const failing = (error: Error) => ({
    close: () => undefined,
    prepare: () => ({
      all: () => {
        throw error;
      },
      get: () => {
        throw error;
      },
    }),
  });
  const told = new Error('The file is loaded again.');

  it.each(['SQLITE_CORRUPT', 'SQLITE_NOTADB', 'SQLITE_IOERR_READ', 'SQLITE_IOERR_VNODE'])(
    'reports %s while it is read',
    (code) => {
      const seen: unknown[] = [];
      const error = withCode(code);
      const handle = watchForDamage(failing(error), (damage) => {
        seen.push(damage);
        throw told;
      });
      expect(() => handle.prepare('SELECT 1').all()).toThrow(told);
      expect(() => handle.prepare('SELECT 1').get()).toThrow(told);
      expect(seen).toEqual([error, error]);
    },
  );

  it('passes on what is not damage', () => {
    const error = withCode('SQLITE_ERROR', 'no such column: x');
    const handle = watchForDamage(failing(error), () => {
      throw told;
    });
    expect(() => handle.prepare('SELECT x').all()).toThrow(error);
  });
});
