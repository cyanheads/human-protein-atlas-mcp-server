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

function explain(
  reader: DiseaseReader,
  request: Partial<PlasmaRequest>,
  paging: { limit?: number; offset?: number } = {},
): string[] {
  const question = settleControl(reader, { direction: 'any', maxAdjustedP: 0.05, ...request });
  const offset = paging.offset ?? 0;
  const page = findChanges(reader, question, { limit: paging.limit ?? 25, offset });
  return explainAnswer(reader, BUNDLED_SNAPSHOT, question, page, offset);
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

describe('later groups on a page', () => {
  it('names both Explore HT (with offset) and SomaScan (with platform) when ending inside Explore 1536', async () => {
    const reader = await without(/^$/);
    const request = { disease: 'Ovarian cancer', control: 'all_other' as const };
    expect(explain(reader, request, { limit: 2, offset: 0 })).toEqual([
      'Later groups follow: 3 Olink Explore HT rows (pass offset 4) and 3 SomaScan rows (pass platform somascan).',
    ]);
    expect(explain(reader, request, { limit: 4, offset: 0 })).toEqual([
      'Later groups follow: 3 Olink Explore HT rows (pass offset 4) and 3 SomaScan rows (pass platform somascan).',
    ]);
  });

  it('names only SomaScan once the page reaches Explore HT, and nothing once it reaches SomaScan', async () => {
    const reader = await without(/^$/);
    const request = { disease: 'Ovarian cancer', control: 'all_other' as const };
    expect(explain(reader, request, { limit: 2, offset: 4 })).toEqual([
      '3 SomaScan rows follow. Pass platform somascan to start there.',
    ]);
    expect(explain(reader, request, { limit: 3, offset: 2 })).toEqual([
      '3 SomaScan rows follow. Pass platform somascan to start there.',
    ]);
    expect(explain(reader, request, { limit: 2, offset: 6 })).toEqual([]);
  });

  it('names Explore HT with offset when platform is olink', async () => {
    const reader = await without(/^$/);
    expect(
      explain(
        reader,
        { disease: 'Ovarian cancer', control: 'all_other', platform: 'olink' },
        { limit: 2, offset: 0 },
      ),
    ).toEqual(['3 Olink Explore HT rows follow. Pass offset 4 to start there.']);
  });

  it('handles an unknown OID group between Explore HT and SomaScan', async () => {
    const extra = `GFAP\tENSG00000131095\tOID90001\tOvarian cancer\tCancer\tAll other diseases\t0.5\t1.00E-5\t\t\t\t\t\n`;
    const reader = await readerOf('blood_pea_disease_de', `${PLASMA_TSV}${extra}`);
    const request = { disease: 'Ovarian cancer', control: 'all_other' as const };
    expect(explain(reader, request, { limit: 2, offset: 0 })).toEqual([
      'Later groups follow: 3 Olink Explore HT rows (pass offset 4), 1 Olink row (pass offset 7), and 3 SomaScan rows (pass platform somascan).',
    ]);
    expect(explain(reader, request, { limit: 2, offset: 4 })).toEqual([
      'Later groups follow: 1 Olink row (pass offset 7) and 3 SomaScan rows (pass platform somascan).',
    ]);
  });
});
