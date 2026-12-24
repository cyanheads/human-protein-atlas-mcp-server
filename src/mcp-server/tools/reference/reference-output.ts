/**
 * @fileoverview The output of `hpa_list_reference`.
 * @module mcp-server/tools/reference/reference-output
 */

import { z } from '@cyanheads/mcp-ts-core';
import { nextOffsetField } from '@/mcp-server/shared/schemas.js';
import { INDEX_FILES } from '@/services/index/types.js';
import { REFERENCE_TOPICS } from '@/services/vocabulary/types.js';

const entrySchema = z
  .object({
    value: z.string().describe('The name to pass, or the label explained.'),
    description: z.string().optional().describe('What it means, holds, or is accepted by.'),
    sources: z
      .array(z.string())
      .optional()
      .describe(
        'Sources that have the name, to pass with it. Under cancers, the evidence of hpa_get_cancer_evidence that covers it.',
      ),
    group: z
      .string()
      .optional()
      .describe(
        "What it belongs to: a tissue's, cell type's, or cell line's class group, a keyword's type, a multiplex cell type's tissue, a tumor label's cancer, a disease's class, or a value's search field.",
      ),
    aliases: z.array(z.string()).optional().describe('Other names accepted for it.'),
    count: z.number().optional().describe('How many names or values it holds.'),
    url: z.string().optional().describe('Where to read or download it.'),
  })
  .describe('One entry.');

const fileSchema = z
  .object({
    file: z.enum(INDEX_FILES).describe('Data file, by its name at HPA.'),
    used_by: z.array(z.string()).describe('Tools that read it.'),
    state: z
      .enum(['not_loaded', 'loading', 'ready', 'failed'])
      .describe(
        'not_loaded: this server has not opened it yet. First use downloads it unless an earlier run kept it, which takes up to 20 seconds.',
      ),
    rows: z.number().optional().describe('Rows in the file. Only when ready.'),
    file_date: z.string().optional().describe('When HPA last changed the file, YYYY-MM-DD.'),
    bytes_done: z.number().optional().describe('Expanded bytes read so far. Only while loading.'),
    bytes_total: z.number().optional().describe('Expanded bytes in all. Only while loading.'),
    last_error: z.string().optional().describe('Why the last load failed.'),
    retry_at: z
      .string()
      .optional()
      .describe('When a failed file can be loaded again, ISO 8601, UTC.'),
  })
  .describe('One data file.');

const statusSchema = z.object({
  release: z.string().describe('HPA release in use.'),
  release_date: z.string().describe('Date of the release, YYYY-MM-DD.'),
  checked_at: z
    .string()
    .optional()
    .describe('When HPA last said which release it serves, ISO 8601, UTC. Absent until it has.'),
  snapshot: z
    .enum(['bundled', 'cached', 'refreshed'])
    .describe(
      'Where the names come from. bundled: this package. cached: saved by an earlier run. refreshed: read from HPA by this one.',
    ),
  storage: z
    .enum(['disk', 'memory'])
    .describe('Where data files are kept. memory: the folder for them cannot be written.'),
  files: z.array(fileSchema).describe('The data files. Everything else is read live.'),
});

export const referenceOutput = z.object({
  topic: z.enum(REFERENCE_TOPICS).describe('The topic asked for.'),
  entries: z.array(entrySchema).describe('One page of entries. Empty for data_status.'),
  total: z.number().describe('Entries that match, over all pages.'),
  next_offset: nextOffsetField,
  status: statusSchema.optional().describe('Only for data_status.'),
});

export type ReferenceOutput = z.output<typeof referenceOutput>;
export type DataStatus = z.output<typeof statusSchema>;
