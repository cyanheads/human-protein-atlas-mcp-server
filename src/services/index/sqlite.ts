/**
 * @fileoverview Read-only SQLite access to a finished data file, and what a
 * driver's error means. The framework's `openSqliteHandle` switches a file to
 * WAL, whose side files need a writable folder and go by path, so it is used for
 * loading only. Finished files are opened here, with the drivers directly.
 * @module services/index/sqlite
 */

import { pathToFileURL } from 'node:url';
import { openSqliteHandle, type SqlValue } from '@cyanheads/mcp-ts-core/mirror';
import { runtimeCaps } from '@cyanheads/mcp-ts-core/utils';

/** A prepared query. Parameters bind to `?` placeholders in order. */
export interface ReadStatement<TRow> {
  all(...params: SqlValue[]): TRow[];
  /** The first row, or undefined on both drivers. */
  get(...params: SqlValue[]): TRow | undefined;
}

/** An open database, for reading. The framework's own handle fits as well. */
export interface ReadHandle {
  close(): void;
  prepare<TRow>(sql: string): ReadStatement<TRow>;
}

type DriverValue = bigint | number | string | null;

/** The part of `bun:sqlite` and `better-sqlite3` used here; both behave alike in it. */
interface DriverDatabase {
  /** `bun:sqlite` releases the file only when told to finalize what is still prepared. */
  close(finalize?: boolean): void;
  prepare(sql: string): {
    all(...params: DriverValue[]): unknown[];
    get(...params: DriverValue[]): unknown;
  };
}

interface BunDriver {
  readonly constants: { readonly SQLITE_OPEN_READONLY: number; readonly SQLITE_OPEN_URI: number };
  readonly Database: new (path: string, flags: number) => DriverDatabase;
}

interface NodeDriver {
  readonly default: new (
    path: string,
    options: { readonly fileMustExist: boolean; readonly readonly: boolean },
  ) => DriverDatabase;
}

/** Typed as plain strings so that `tsc` doesn't look for either module. */
const BUN_DRIVER: string = 'bun:sqlite';
const NODE_DRIVER: string = 'better-sqlite3';

async function openDriver(path: string): Promise<DriverDatabase> {
  if (runtimeCaps.isBun) {
    const { constants, Database } = (await import(BUN_DRIVER)) as BunDriver;
    // On macOS Bun uses the system's SQLite, which can't read from a file any more
    // once another process has replaced or deleted it (see `isReplaced`). Opened as
    // one that never changes, the pages it has already read stay readable.
    return new Database(
      `${pathToFileURL(path).href}?immutable=1`,
      constants.SQLITE_OPEN_READONLY | constants.SQLITE_OPEN_URI,
    );
  }
  const { default: Database } = (await import(NODE_DRIVER)) as NodeDriver;
  return new Database(path, { readonly: true, fileMustExist: true });
}

/** `better-sqlite3` binds a number as REAL, so whole numbers go in as integers on both drivers. */
const toDriverValue = (value: SqlValue): DriverValue =>
  typeof value === 'number' && Number.isSafeInteger(value) ? BigInt(value) : value;

/** Opens an existing file for reading only. Throws the driver's own error when it can't. */
export async function openReadOnly(path: string): Promise<ReadHandle> {
  const database = await openDriver(path);
  return {
    close: () => database.close(true),
    prepare<TRow>(sql: string): ReadStatement<TRow> {
      const statement = database.prepare(sql);
      return {
        all: (...params) => statement.all(...params.map(toDriverValue)) as TRow[],
        get: (...params) =>
          (statement.get(...params.map(toDriverValue)) ?? undefined) as TRow | undefined,
      };
    },
  };
}

/**
 * Watches for a page that is broken or can't be read any more. Opening a file
 * reads only its first pages, so damage further in shows later.
 *
 * @param onDamage Closes the file, and throws what the caller is told.
 */
export function watchForDamage(
  handle: ReadHandle,
  onDamage: (error: unknown) => never,
): ReadHandle {
  const watch = <T>(read: () => T): T => {
    try {
      return read();
    } catch (error) {
      if (isDamage(error) || errorCode(error)?.startsWith('SQLITE_IOERR')) onDamage(error);
      throw error;
    }
  };
  return {
    close: () => handle.close(),
    prepare<TRow>(sql: string): ReadStatement<TRow> {
      const statement = handle.prepare<TRow>(sql);
      return {
        all: (...params) => watch(() => statement.all(...params)),
        get: (...params) => watch(() => statement.get(...params)),
      };
    },
  };
}

let driverWorks = false;

/**
 * Opens an empty database in memory, once per process, so that a platform
 * without a working driver is told apart from a damaged file, and nothing is
 * downloaded for it.
 *
 * @throws {McpError} from the framework, without a path.
 */
export async function requireSqlite(): Promise<void> {
  if (driverWorks) return;
  (await openSqliteHandle(':memory:')).close();
  driverWorks = true;
}

/** The `code` of an error or of what caused it: a driver's, such as `SQLITE_FULL`, or the system's, such as `EACCES`. */
export function errorCode(error: unknown): string | undefined {
  for (let current = error; current instanceof Error; current = current.cause) {
    const { code } = current as { code?: unknown };
    if (typeof code === 'string') return code;
  }
  return;
}

/** The file isn't a database, or is a broken one. */
export const isDamage = (error: unknown): boolean =>
  /^SQLITE_(CORRUPT|NOTADB)/.test(errorCode(error) ?? '');

/** Another process has replaced or deleted the open file, which macOS's own SQLite then stops reading. */
export const isReplaced = (error: unknown): boolean => errorCode(error) === 'SQLITE_IOERR_VNODE';

/** Two rows were given one key. */
export const isRepeatedKey = (error: unknown): boolean =>
  /^SQLITE_CONSTRAINT/.test(errorCode(error) ?? '');

/** The folder can't take the file: no permission, no space, or a failing disk. */
export const isStorageFailure = (error: unknown): boolean =>
  /^(E[A-Z]+|SQLITE_(CANTOPEN|FULL|IOERR|PERM|READONLY)\w*)$/.test(errorCode(error) ?? '');
