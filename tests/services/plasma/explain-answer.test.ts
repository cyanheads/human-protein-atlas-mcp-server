/**
 * @fileoverview Tests for the sentences about an answer from the plasma profiles that
 * depend on what the file lacks.
 * @module tests/services/plasma/explain-answer.test
 */

import { describe, expect, it } from 'vitest';
import type { DiseaseReader } from '@/services/index/types.js';
import { findChanges, type PlasmaRequest, settleControl } from '@/services/plasma/comparison.js';
import { explainAnswer, explainMultiPlatformAnswer } from '@/services/plasma/explain-answer.js';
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

describe('sort by importance', () => {
  it('notes omitted max_adjusted_p, keeps full healthy coverage, and counts all_other importance on empty healthy', async () => {
    const reader = await without(/^$/);
    // Ovarian cancer healthy settled with sort: importance and no maxAdjustedP.
    const whole = explain(reader, {
      disease: 'Ovarian cancer',
      sort: 'importance',
      maxAdjustedP: undefined,
    });
    expect(whole).toEqual([
      'control was not given, so these rows compare with healthy people.',
      'Healthy controls cover 5 Olink assays.',
      'Against all other diseases, 8 assays have published model importance; repeat with control all_other.',
      'sort is importance without max_adjusted_p, so no adjusted p cutoff was applied.',
    ]);

    // CRHR1 in Ovarian cancer: healthy row has no importance, all_other row has importance 3.2.
    const emptyHealthy = explain(reader, {
      disease: 'Ovarian cancer',
      genes: genes(CRHR1),
      sort: 'importance',
      maxAdjustedP: undefined,
    });
    expect(emptyHealthy).toEqual([
      'control was not given, so these rows compare with healthy people.',
      'Against all other diseases, 1 row has published model importance; repeat with control all_other.',
      'sort is importance without max_adjusted_p, so no adjusted p cutoff was applied.',
      'CRHR1 was measured in Ovarian cancer against healthy controls; none had published model importance.',
    ]);
    expect(emptyHealthy.join(' ')).not.toContain('undefined');
  });

  it('distinguishes missing model importance from direction and max_adjusted_p filtering', async () => {
    const reader = await without(/^$/);
    // Zero hits because direction filtered out the 3 positive importance rows.
    const wrongDir = explain(reader, {
      disease: 'Ovarian cancer',
      control: 'healthy',
      direction: 'down',
      sort: 'importance',
      maxAdjustedP: undefined,
    });
    expect(wrongDir).toEqual([
      'sort is importance without max_adjusted_p, so no adjusted p cutoff was applied.',
      '5 assays were measured in Ovarian cancer against healthy controls; none with published model importance went down. 3 rows went up: repeat with direction up.',
    ]);

    // Zero hits because explicit maxAdjustedP filtered out the 3 importance rows.
    const tightP = explain(reader, {
      disease: 'Ovarian cancer',
      control: 'healthy',
      sort: 'importance',
      maxAdjustedP: 1e-80,
    });
    expect(tightP).toEqual([
      '5 assays were measured in Ovarian cancer against healthy controls; none with published model importance passed adjusted p 1e-80. 3 rows have published model importance; repeat without max_adjusted_p.',
    ]);

    // Mixed per-gene: MUC16 passes, CRHR1 has no importance in healthy, PAEP has importance (p=2.63e-53) filtered by maxAdjustedP=1e-60.
    const mixed = explain(reader, {
      disease: 'Ovarian cancer',
      control: 'healthy',
      genes: genes(PLASMA_GENES.GFAP, PLASMA_GENES.PAEP, 'ENSG00000063854'),
      sort: 'importance',
      maxAdjustedP: 1e-60,
    });
    expect(mixed).toEqual([
      'GFAP was measured in this comparison, and has no published model importance.',
      'PAEP was measured in this comparison, and no row with model importance passed adjusted p 1e-60.',
    ]);
  });
});

describe('cross-platform agreement notices', () => {
  it('names profiled technologies when fewer than min_platforms exist', async () => {
    const reader = await without(/^$/);
    const gliomaPage = reader.searchByPlatforms({
      disease: 'Glioma',
      direction: 'any',
      minPlatforms: 2,
      limit: 25,
      offset: 0,
    });
    expect(
      explainMultiPlatformAnswer(
        reader,
        { disease: 'Glioma', direction: 'any', minPlatforms: 2 },
        gliomaPage,
      ),
    ).toEqual([
      'HPA profiled Glioma on 1 technology (Olink Explore 1536), so min_platforms 2 cannot match.',
    ]);

    const vasculitisPage = reader.searchByPlatforms({
      disease: 'Vasculitis',
      direction: 'any',
      minPlatforms: 3,
      limit: 25,
      offset: 0,
    });
    expect(
      explainMultiPlatformAnswer(
        reader,
        { disease: 'Vasculitis', direction: 'any', minPlatforms: 3 },
        vasculitisPage,
      ),
    ).toEqual([
      'HPA profiled Vasculitis on 2 technologies (Olink Explore HT and SomaScan), so min_platforms 3 cannot match. Repeat with min_platforms 2.',
    ]);
  });

  it('suggests opposite direction or min_platforms 2 on zero hits and names non-agreeing genes', async () => {
    const reader = await without(/^$/);
    const downPage = reader.searchByPlatforms({
      disease: 'Ovarian cancer',
      direction: 'down',
      minPlatforms: 2,
      limit: 25,
      offset: 0,
    });
    expect(
      explainMultiPlatformAnswer(
        reader,
        { disease: 'Ovarian cancer', direction: 'down', minPlatforms: 2 },
        downPage,
      ),
    ).toEqual([
      'No protein agreed across at least 2 technologies going down in Ovarian cancer (adjusted p < 0.05 and |log2 fold change| >= 0.5). 2 proteins went up: repeat with direction up.',
    ]);

    const paepThree = reader.searchByPlatforms({
      disease: 'Ovarian cancer',
      ensemblIds: [PLASMA_GENES.PAEP],
      direction: 'any',
      minPlatforms: 3,
      limit: 25,
      offset: 0,
    });
    expect(
      explainMultiPlatformAnswer(
        reader,
        {
          disease: 'Ovarian cancer',
          genes: genes(PLASMA_GENES.PAEP),
          direction: 'any',
          minPlatforms: 3,
        },
        paepThree,
      ),
    ).toEqual([
      'No protein agreed across all 3 technologies in Ovarian cancer (adjusted p < 0.05 and |log2 fold change| >= 0.5). 1 protein agrees across 2 technologies: repeat with min_platforms 2.',
    ]);

    const mixedGenes = genes(MUC16, ALB);
    const mixedPage = reader.searchByPlatforms({
      disease: 'Ovarian cancer',
      ensemblIds: mixedGenes.map((g) => g.ensemblId),
      direction: 'any',
      minPlatforms: 2,
      limit: 25,
      offset: 0,
    });
    expect(
      explainMultiPlatformAnswer(
        reader,
        { disease: 'Ovarian cancer', genes: mixedGenes, direction: 'any', minPlatforms: 2 },
        mixedPage,
      ),
    ).toEqual([
      'ALB was measured in this comparison, and did not agree across at least 2 technologies (adjusted p < 0.05 and |log2 fold change| >= 0.5).',
    ]);
  });
});
