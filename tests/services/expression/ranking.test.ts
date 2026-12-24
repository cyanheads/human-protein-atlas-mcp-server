/**
 * @fileoverview Tests for the order of values and the standing of one among them.
 * @module tests/services/expression/ranking.test
 */

import { describe, expect, it } from 'vitest';
import { rankValues, standingOf } from '@/services/expression/ranking.js';

const ranked = (values: Readonly<Record<string, number>>) =>
  rankValues(Object.entries(values).map(([name, value]) => ({ name, value })));

const standing = (values: Readonly<Record<string, number>>, name: string) =>
  standingOf(ranked(values), values[name] ?? Number.NaN, [name]);

it('values stand highest first, and equal ones by name whatever the letter case', () => {
  const names = ranked({ Zeta: 1, beta: 2, Alpha: 2, 'Müller glia': 1, muscle: 1 });
  expect(names.map(({ name }) => name)).toEqual(['Alpha', 'beta', 'Müller glia', 'muscle', 'Zeta']);
});

describe('a name', () => {
  it('shares its rank with an equal one, and the next skips a place', () => {
    const values = { a: 10, b: 10, c: 5 };
    const next = { rank: 1, nextValue: 10, foldOverNext: 1 };
    expect(standing(values, 'a')).toEqual({ ...next, nextName: 'b' });
    expect(standing(values, 'b')).toEqual({ ...next, nextName: 'a' });
    expect(standing(values, 'c')?.rank).toBe(3);
  });

  it('has no fold over zero, and no next name when it stands alone', () => {
    expect(standing({ a: 3, b: 0 }, 'a')).toEqual({ rank: 1, nextName: 'b', nextValue: 0 });
    expect(standing({ a: 3 }, 'a')).toEqual({ rank: 1 });
  });

  it('of a group is compared with the names outside it alone', () => {
    const values = ranked({ testis: 20, cerebellum: 10, 'cerebral cortex': 9, liver: 4 });
    expect(standingOf(values, 10, ['cerebellum', 'cerebral cortex'])).toEqual({
      rank: 2,
      nextName: 'testis',
      nextValue: 20,
      foldOverNext: 0.5,
    });
    expect(standingOf(values, 20, ['testis', 'cerebellum', 'cerebral cortex'])).toEqual({
      rank: 1,
      nextName: 'liver',
      nextValue: 4,
      foldOverNext: 5,
    });
  });

  it('has no standing where every value is 0', () => {
    expect(standing({ a: 0, b: 0 }, 'a')).toBeUndefined();
  });

  it.each([
    [1, 3, 0.33],
    [200, 3, 66.67],
    [0.1, 920.3, 0.0001],
    [0, 920.3, 0],
  ])('at %f against %f has the fold %f', (value, other, fold) => {
    expect(standing({ a: value, b: other }, 'a')?.foldOverNext).toBe(fold);
  });
});
