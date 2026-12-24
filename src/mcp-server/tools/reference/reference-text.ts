/**
 * @fileoverview A reference answer as Markdown.
 * @module mcp-server/tools/reference/reference-text
 */

import { facts, heading, link, sections, table, titled } from '@/mcp-server/shared/render.js';
import type { DataStatus, ReferenceOutput } from './reference-output.js';

export const renderReference = (result: ReferenceOutput): string =>
  sections(
    heading(2, result.topic),
    result.status && renderStatus(result.status),
    table(
      ['Value', 'Description', 'Group', 'Sources', 'Also accepted', 'Count', 'Address'],
      result.entries.map(({ aliases, count, description, group, sources, url, value }) => [
        value,
        description,
        group,
        sources,
        aliases,
        count,
        url === undefined ? undefined : link(url, url),
      ]),
    ),
    // For data_status there are none, which isn't a search that found nothing.
    facts(
      [result.status ? 'Reference entries' : 'Entries that match', result.total],
      ['Next offset', result.next_offset],
    ),
  );

const renderStatus = (status: DataStatus): string =>
  sections(
    facts(
      ['Release', status.release],
      ['Release date', status.release_date],
      ['Checked at', status.checked_at],
      ['Names', status.snapshot],
      ['Data files kept in', status.storage],
    ),
    titled(
      3,
      'Data files',
      table(
        [
          'File',
          'Used by',
          'State',
          'Rows',
          'File date',
          'Bytes read',
          'Bytes in all',
          'Last error',
          'Can be loaded again at',
        ],
        status.files.map((file) => [
          file.file,
          file.used_by,
          file.state,
          file.rows,
          file.file_date,
          file.bytes_done,
          file.bytes_total,
          file.last_error,
          file.retry_at,
        ]),
      ),
    ),
  );
