/**
 * @fileoverview Reads a downloaded archive into an empty database, in one
 * transaction that is committed only when every check has passed.
 * @module services/index/archive-loader
 */

import { setImmediate as nextTurn } from 'node:timers/promises';
import type { SqliteHandle } from '@cyanheads/mcp-ts-core/mirror';
import type { FileLoader, RowWriter } from './file-loaders.js';
import { FileRefused } from './file-refused.js';
import { isRepeatedKey } from './sqlite.js';
import { expandZipMember, readZipMember } from './zip-reader.js';

/** The largest data file expands to 66 MB. */
const MAX_EXPANDED_BYTES = 150_000_000;

export interface LoadOptions {
  /** Facts about the file, stored beside its tables. `rows` and what the reader needs are added. */
  readonly meta: Readonly<Record<string, string>>;
  /** Called after every piece, with expanded bytes. */
  readonly onProgress?: ((done: number, total: number) => void) | undefined;
  readonly signal: AbortSignal;
}

/**
 * Loads `archive`, giving the event loop a turn after every piece. After an
 * error the database is half filled, and the caller throws it away.
 *
 * @throws {FileRefused} when the file fails a check.
 */
export async function loadArchive(
  db: SqliteHandle,
  loader: FileLoader,
  archive: Uint8Array,
  { meta, onProgress, signal }: LoadOptions,
): Promise<void> {
  const member = readZipMember(archive);
  const rows = createRowReader(db, loader);
  try {
    db.exec(`${loader.schema} CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT); BEGIN;`);
    const decoder = new TextDecoder();
    let done = 0;
    let rest = '';
    for await (const piece of expandZipMember(member, MAX_EXPANDED_BYTES)) {
      const lines = (rest + decoder.decode(piece, { stream: true })).split('\n');
      rest = lines.pop() ?? '';
      for (const line of lines) rows.read(line);
      done += piece.byteLength;
      onProgress?.(done, member.expandedBytes);
      await nextTurn();
      signal.throwIfAborted();
    }
    rows.read(rest);

    const found = rows.end();
    const insert = db.prepare('INSERT INTO meta VALUES (?, ?)');
    for (const [key, value] of Object.entries({ ...meta, ...found })) insert.run(key, value);
    db.exec('COMMIT');
  } catch (error) {
    if (isRepeatedKey(error)) {
      throw new FileRefused('Rows that were unique or grouped by gene no longer are.', {
        cause: error,
      });
    }
    throw error;
  }
}

/** Splits lines into cells and hands them to the file's writer. The first line is the header. */
function createRowReader(db: SqliteHandle, loader: FileLoader) {
  let header: string[] | undefined;
  let cells: string[] = [];
  let writer: RowWriter | undefined;
  let count = 0;

  const start = (line: string): RowWriter => {
    const names = line.split('\t');
    const missing = loader.columns.filter((column) => !names.includes(column));
    if (missing.length > 0) {
      throw new FileRefused(
        `The file no longer has the ${missing.length === 1 ? 'column' : 'columns'} ${missing.join(', ')}.`,
      );
    }
    header = names;
    return loader.start(db, (column) => {
      const place = names.indexOf(column);
      // Every row is checked to be as wide as the header.
      return () => cells[place] as string;
    });
  };

  return {
    read(line: string): void {
      if (!header || !writer) {
        writer = start(line);
        return;
      }
      if (line === '') return;
      cells = line.split('\t');
      if (cells.length !== header.length) {
        throw new FileRefused('A row does not have as many cells as the header.');
      }
      writer.row();
      count++;
    },
    /** What the file held, as text for `meta`. */
    end(): Record<string, string> {
      const facts = writer?.end() ?? {};
      if (count < loader.minimumRows) {
        throw new FileRefused(
          `The file has ${count.toLocaleString('en-US')} rows, and at least ${loader.minimumRows.toLocaleString('en-US')} were expected.`,
        );
      }
      return {
        rows: String(count),
        ...Object.fromEntries(
          Object.entries(facts).map(([key, value]) => [key, JSON.stringify(value)]),
        ),
      };
    },
  };
}
