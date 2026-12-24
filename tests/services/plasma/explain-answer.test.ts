/**
 * @fileoverview Tests for the sentences about an answer from the plasma profiles that
 * depend on what the file lacks.
 * @module tests/services/plasma/explain-answer.test
 */

import { describe, expect, it } from 'vitest';
import type { DiseaseReader } from '@/services/index/types.js';
import { findChanges, type PlasmaRequest, settleControl } from '@/services/plasma/comparison.js';
import { explainAnswer } from '@/services/plasma/explain-answer.js';
import type { GeneEntry } from '@/services/vocabulary/types.js';
import { BUNDLED_SNAPSHOT } from '../../helpers/bundled-snapshot.js';
import { closeReadersAfterEach, readerOf } from '../../helpers/data-files.js';
import { PLASMA_GENES, PLASMA_TSV } from '../../helpers/plasma-rows.js';

closeReadersAfterEach();

const { ALB, CRHR1, MUC16, PINX1 } = PLASMA_GENES;

/** The profiles without the rows a pattern matches. */
const without = (pattern: RegExp): Promise<DiseaseReader> =>
  readerOf(
    'blood_pea_disease_de',
    PLASMA_TSV.split('\n')
      .filter((line) => !pattern.test(line))
      .join('\n'),
  );

const genes = (...ids: readonly string[]): GeneEntry[] =>
  ids.flatMap((id) => BUNDLED_SNAPSHOT.genes.get(id) ?? []);

function explain(reader: DiseaseReader, request: Partial<PlasmaRequest>): string[] {
  const question = settleControl(reader, { direction: 'any', maxAdjustedP: 0.05, ...request });
  const page = findChanges(reader, question, { limit: 25, offset: 0 });
  return explainAnswer(reader, BUNDLED_SNAPSHOT, question, page, 0);
}

describe('two genes of one symbol', () => {
  it('are told apart when only one of them was measured', async () => {
    const reader = await without(new RegExp(`^PINX1\t${PINX1[1]}`));
    expect(explain(reader, { genes: genes(...PINX1), control: 'all_other' })).toEqual([
      `PINX1 (${PINX1[1]}) was not measured in these plasma profiles.`,
    ]);
  });

  it('are told apart when only one of them was compared as asked', async () => {
    const reader = await without(new RegExp(`^PINX1\t${PINX1[1]}.*Malaria`));
    expect(
      explain(reader, { disease: 'Malaria', genes: genes(...PINX1), control: 'all_other' }),
    ).toEqual([
      `PINX1 (${PINX1[1]}) was not measured for Malaria; repeat without disease to see where it was.`,
    ]);
  });

  it('need no ID when only one of them was asked for', async () => {
    const reader = await without(/^$/);
    expect(
      explain(reader, { disease: 'Ovarian cancer', genes: genes(PINX1[0]), control: 'all_other' }),
    ).toEqual([
      'PINX1 was measured in Ovarian cancer against all other diseases; none passed adjusted p 0.05. The closest was 0.594.',
    ]);
  });
});

describe('a control settled here', () => {
  it('is all other diseases for a gene the disease has no healthy row of, and names the gene', async () => {
    const reader = await without(/^$/);
    expect(explain(reader, { disease: 'Ovarian cancer', genes: genes(ALB) })).toEqual([
      'control was not given. HPA has no healthy comparison for ALB, so these rows compare with all other diseases.',
      'ALB was measured in Ovarian cancer against all other diseases; none passed adjusted p 0.05. The closest was 0.792.',
    ]);
  });

  it('counts the other comparison for a gene in one word when one row passes', async () => {
    // Against all others, CRHR1 passes in seven conditions. This leaves pregnancy.
    const reader = await without(/^CRHR1\t.*\tOID41054\t(?!Pregnancy)/);
    const [settled, covered, others] = explain(reader, { genes: genes(CRHR1) });
    expect(settled).toBe('control was not given, so these rows compare with healthy people.');
    expect(covered).toMatch(/^Healthy controls cover 59 of the \d\d conditions\.$/);
    expect(others).toBe('Against all other diseases, 1 row passes; repeat with control all_other.');
  });

  it('is the one it would be without direction and p', async () => {
    const reader = await without(/^$/);
    for (const direction of ['any', 'up', 'down'] as const) {
      for (const maxAdjustedP of [0, 0.05, 1]) {
        const request = { direction, maxAdjustedP, genes: genes(MUC16) };
        expect(settleControl(reader, request).control).toBe('healthy');
        expect(settleControl(reader, { ...request, platform: 'somascan' }).control).toBe(
          'all_other',
        );
        expect(settleControl(reader, { ...request, disease: "Parkinson's disease" }).control).toBe(
          'all_other',
        );
      }
    }
  });
});
