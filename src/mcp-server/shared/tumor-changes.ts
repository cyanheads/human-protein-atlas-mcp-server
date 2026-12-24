/**
 * @fileoverview How protein in tumor against normal tissue reads in an answer, on every
 * tool that shows it: its fields, its rows, and its table.
 * @module mcp-server/shared/tumor-changes
 */

import { z } from '@cyanheads/mcp-ts-core';
import type { TumorChange } from '@/services/cancer/gene-evidence.js';
import { type Renderable, table } from './render.js';

export const tumorChangeSchema = z
  .object({
    cancer: z.string().describe('CPTAC label of the cancer.'),
    log2_fold_change: z
      .number()
      .describe('Protein in tumor over normal tissue. Above 0 is more in tumor.'),
    adjusted_p: z.number().describe('Adjusted p-value.'),
    adjusted_p_text: z.string().describe('The adjusted p-value as HPA wrote it.'),
  })
  .describe('One cancer.');

export type TumorChangeRow = z.output<typeof tumorChangeSchema>;

export const describeTumorChanges = (results: readonly TumorChange[]): TumorChangeRow[] =>
  results.map((change) => ({
    cancer: change.cancer,
    log2_fold_change: change.log2FoldChange,
    adjusted_p: change.adjustedP,
    adjusted_p_text: change.adjustedPText,
  }));

/** @param rows Each result under the label of its gene. */
export const tumorChangesTable = (
  rows: readonly (readonly [gene: string, change: TumorChangeRow])[],
): string | undefined =>
  table(
    ['Gene', 'Cancer', 'log2 fold change', 'Adjusted p', 'p as published'],
    rows.map(([gene, change]): Renderable[] => [
      gene,
      change.cancer,
      change.log2_fold_change,
      change.adjusted_p,
      change.adjusted_p_text,
    ]),
  );
