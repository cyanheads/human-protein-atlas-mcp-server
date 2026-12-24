/**
 * @fileoverview Lists the names other tools accept, explains HPA's labels, and
 * reports the release and data files in use.
 * @module mcp-server/tools/definitions/list-reference.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import type { CreditKey } from '@/mcp-server/shared/credits.js';
import { baseEnrichment, baseTrailer, finishAnswer } from '@/mcp-server/shared/enrichment.js';
import {
  applyLimit,
  limitInput,
  nextOffset,
  noteOffsetPastEnd,
  offsetInput,
} from '@/mcp-server/shared/limits.js';
import { optionalText, requiredChoice } from '@/mcp-server/shared/schemas.js';
import { readDataStatus } from '@/mcp-server/tools/reference/data-status.js';
import { referenceOutput } from '@/mcp-server/tools/reference/reference-output.js';
import { renderReference } from '@/mcp-server/tools/reference/reference-text.js';
import { given } from '@/services/atlas/record-xml.js';
import { describeTopic, type ListTopic, readTopic } from '@/services/reference/read-topic.js';
import { hasWords } from '@/services/reference/reference-entry.js';
import { withRelease } from '@/services/vocabulary/release.js';
import { REFERENCE_TOPICS } from '@/services/vocabulary/types.js';

const TOOL_NAME = 'hpa_list_reference';

const DEFAULT_LIMIT = 50;
const MAX_ENTRIES = 1000;

/** Topics whose data has a credit of its own. */
const TOPIC_CREDITS: ReadonlyMap<ListTopic, CreditKey> = new Map<ListTopic, CreditKey>([
  ['diseases', 'plasma'],
  ['protein_classes', 'protein_classes'],
]);

export const listReferenceTool = tool(TOOL_NAME, {
  title: 'List reference names',
  description:
    "List the names other hpa_ tools accept, explain what the atlas's labels mean, and report which release and data files are in use.",
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: true },
  input: z.object({
    topic: requiredChoice(
      REFERENCE_TOPICS,
      'What to list. sources: the expression sources and what accepts each. tissues, cell_types, brain, immune_cells, cell_lines, and cancers: names for focus, elevated_in, value_limits, names, and cancer. diseases, protein_classes, keywords, and locations: values for the inputs of those names. multiplex: tissues and cell types for stained_cell_type. classification_rules and reliability_labels: what labels mean. search_fields: fields for advanced_query. data_status: the release and data files in use. licences and bulk_files: terms and downloads.',
    ),
    filter: optionalText(
      "Words the name must contain. A name's group and its other accepted names count too, so a class group finds its members and a search field its values.",
    ),
    limit: limitInput(
      DEFAULT_LIMIT,
      'Entries to return. Default 50; a larger value returns at most 1,000 and says so.',
    ),
    offset: offsetInput(),
  }),
  output: referenceOutput,
  enrichment: baseEnrichment,
  enrichmentTrailer: baseTrailer,
  errors: [
    {
      reason: 'limit_too_large',
      code: JsonRpcErrorCode.ValidationError,
      when: 'limit is over the cap and clamping is off.',
      recovery:
        'Repeat the call with limit at or below the cap named in this error, then continue with offset.',
      thrownBy: 'service',
    },
    {
      reason: 'deadline_exceeded',
      code: JsonRpcErrorCode.Timeout,
      when: 'The call used its 50 seconds.',
      retryable: true,
      recovery: 'Repeat this same call. Parts already read are kept, so it continues from there.',
      thrownBy: 'service',
    },
    {
      reason: 'data_loading',
      code: JsonRpcErrorCode.ServiceUnavailable,
      when: 'The file with the diseases is still downloading.',
      retryable: true,
      recovery:
        'Wait the seconds in retryAfter, then repeat this same call. hpa_list_reference with topic data_status shows progress.',
      thrownBy: 'service',
    },
    {
      reason: 'data_load_failed',
      code: JsonRpcErrorCode.ServiceUnavailable,
      when: 'The last download or load of the file with the diseases failed.',
      retryable: true,
      recovery:
        'Repeat the call after the seconds in retryAfter. hpa_list_reference with topic data_status names the file and the cause.',
      thrownBy: 'service',
    },
  ],

  handler: (input, ctx) =>
    withRelease(ctx, async (scope) => {
      const { notices, snapshot } = scope;
      const { offset, topic } = input;
      if (topic === 'data_status') {
        if (input.filter !== undefined) notices.push('filter does not apply to data_status.');
        finishAnswer(scope, []);
        return { topic, entries: [], total: 0, status: readDataStatus() };
      }

      const limit = applyLimit(scope, TOOL_NAME, input.limit, DEFAULT_LIMIT, MAX_ENTRIES);
      const filter =
        input.filter !== undefined && hasWords(input.filter) ? input.filter : undefined;
      if (input.filter !== undefined && filter === undefined) {
        notices.push('filter holds no letter or digit, so it was left out.');
      }
      const { entries, notices: missing } = await readTopic(scope, topic, filter);
      const page = entries.slice(offset, offset + limit);
      notices.push(...missing, ...(entries.length > 0 ? describeTopic(snapshot, topic) : []));
      noteOffsetPastEnd(scope, offset, entries.length);

      const credit = TOPIC_CREDITS.get(topic);
      finishAnswer(scope, credit ? [credit] : []);
      return {
        topic,
        entries: page.map(({ aliases, count, description, group, sources, url, value }) => ({
          value,
          ...given({
            description,
            sources: sources && [...sources],
            group,
            aliases: aliases && [...aliases],
            count,
            url,
          }),
        })),
        total: entries.length,
        ...given({ next_offset: nextOffset(offset, page.length, entries.length) }),
      };
    }),

  format: (result) => [{ type: 'text', text: renderReference(result) }],
});
