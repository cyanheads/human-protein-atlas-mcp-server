/**
 * @fileoverview The fields every response carries beside its data: release,
 * credit, and one notice.
 * @module mcp-server/shared/enrichment
 */

import { z } from '@cyanheads/mcp-ts-core';
import type { RequestScope } from '@/services/vocabulary/types.js';
import { type CreditKey, creditLine } from './credits.js';
import { text } from './render.js';

/** On every tool. `withRelease` writes `release`, and {@link finishAnswer} the rest. */
export const baseEnrichment = {
  release: z.string().describe('HPA release and its date, such as 26.0, 2026-11-11.'),
  credit: z.string().describe('Credit to pass on with the data.'),
  notice: z
    .string()
    .optional()
    .describe('What was left out or read differently, and what to change next.'),
};

/** Also on the tools that search. */
export const searchEnrichment = {
  ...baseEnrichment,
  applied_filters: z.string().describe('The filters as they ran, after names were matched.'),
  sorted_by: z.string().describe('The order of the rows.'),
};

/** How the fields above read in `content[]`. Spread the ones the tool declares. */
export const baseTrailer = {
  release: { label: 'HPA release' },
  credit: { label: 'Credit' },
  // A notice can repeat the caller's text.
  notice: { render: (notice: string | undefined) => `**Notice:** ${text(notice ?? '')}` },
};
export const searchTrailer = {
  ...baseTrailer,
  applied_filters: {
    render: (applied: string | undefined) => `**Filters:** ${text(applied ?? '')}`,
  },
  sorted_by: { label: 'Sorted by' },
};

/**
 * Has the credit and the collected notices written once the answer is accepted.
 * Call it once, as the last step of a handler: a second notice would replace the
 * first.
 */
export function finishAnswer(scope: RequestScope, credits: Iterable<CreditKey>): void {
  const credit = creditLine(scope.release, credits);
  scope.atEnd(() => {
    scope.ctx.enrich({ credit });
    // Read only now: `withRelease` adds what it learned about the release.
    const notices = [...new Set(scope.notices)];
    if (notices.length > 0) scope.ctx.enrich.notice(notices.join(' '));
  });
}
