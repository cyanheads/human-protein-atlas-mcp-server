/**
 * @fileoverview Orders a gene's values and says where one name stands among all.
 * @module services/expression/ranking
 */

export interface NamedValue {
  /** Cell lines only: the cancer group the line belongs to. */
  readonly group?: string;
  readonly name: string;
  readonly value: number;
}

export interface Standing {
  /** Absent when `nextValue` is 0. */
  readonly foldOverNext?: number;
  /** The highest of all other names. Absent when no other name was measured. */
  readonly nextName?: string;
  readonly nextValue?: number;
  /** One more than the number of names with a higher value, so equal values share a rank. */
  readonly rank: number;
}

/** The same order wherever the server runs. */
export const compareNames = new Intl.Collator('en').compare;

/** Highest first, ties by name. */
export const rankValues = (values: readonly NamedValue[]): NamedValue[] =>
  values.toSorted((one, other) => other.value - one.value || compareNames(one.name, other.name));

/**
 * How a value compares with those of every other name.
 *
 * @param ranked From {@link rankValues}, over all measured names and not one page.
 * @param own The names the value stands for: one, or all members of a group, which
 *   are not compared with each other.
 * @returns undefined where nothing can be compared: every value is 0.
 */
export function standingOf(
  ranked: readonly NamedValue[],
  value: number,
  own: readonly string[],
): Standing | undefined {
  if (!ranked[0]?.value) return;
  const others = ranked.filter(({ name }) => !own.includes(name));
  const [next] = others;
  return {
    rank: others.filter((other) => other.value > value).length + 1,
    ...(next && { nextName: next.name, nextValue: next.value }),
    ...(next && next.value > 0 && { foldOverNext: roundFold(value / next.value) }),
  };
}

/** To two decimals, or to one digit where that would turn a small fold into 0. */
function roundFold(fold: number): number {
  const rounded = Number(fold.toFixed(2));
  return rounded === 0 ? Number(fold.toPrecision(1)) : rounded;
}
