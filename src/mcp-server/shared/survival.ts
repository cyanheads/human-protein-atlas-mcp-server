/**
 * @fileoverview How survival results read in an answer, on every tool that shows them:
 * their fields, their rows, and their table.
 * @module mcp-server/shared/survival
 */

import { z } from '@cyanheads/mcp-ts-core';
import type { SurvivalResult } from '@/services/cancer/gene-evidence.js';
import { given } from '@/utils/given.js';
import { type Renderable, table } from './render.js';

export const tcgaCancerField = z.string().describe('TCGA label of the cancer.');
export const cohortField = z
  .enum(['tcga', 'validation'])
  .describe('tcga, or the independent validation cohort that 10 of the 21 cancers have.');

export const survivalResultSchema = z
  .object({
    cancer: tcgaCancerField,
    cohort: cohortField,
    verdict: z
      .enum(['prognostic', 'unprognostic'])
      .describe('unprognostic is a result: tested, with p at 0.001 or above.'),
    direction: z
      .enum(['favorable', 'unfavorable'])
      .optional()
      .describe('favorable: patients with high RNA lived longer. Absent when unprognostic.'),
    strength: z
      .enum(['potential', 'validated'])
      .optional()
      .describe('validated: both cohorts agree. Absent when unprognostic.'),
    log_rank_p: z.number().describe('Log-rank p-value, not adjusted for the choice of cutoff.'),
    log_rank_p_text: z.string().describe('The p-value as HPA wrote it.'),
  })
  .describe('One cohort of one cancer.');

export type SurvivalRow = z.output<typeof survivalResultSchema>;

export const describeSurvivalResults = (results: readonly SurvivalResult[]): SurvivalRow[] =>
  results.map((result) => ({
    cancer: result.cancer,
    cohort: result.cohort,
    verdict: result.verdict,
    ...given({ direction: result.direction, strength: result.strength }),
    log_rank_p: result.logRankP,
    log_rank_p_text: result.logRankPText,
  }));

/** @param rows Each result under the label of its gene. */
export const survivalTable = (
  rows: readonly (readonly [gene: string, result: SurvivalRow])[],
): string | undefined =>
  table(
    [
      'Gene',
      'Cancer',
      'Cohort',
      'Verdict',
      'Direction',
      'Strength',
      'Log-rank p',
      'p as published',
    ],
    rows.map(([gene, result]): Renderable[] => [
      gene,
      result.cancer,
      result.cohort,
      result.verdict,
      result.direction,
      result.strength,
      result.log_rank_p,
      result.log_rank_p_text,
    ]),
  );
