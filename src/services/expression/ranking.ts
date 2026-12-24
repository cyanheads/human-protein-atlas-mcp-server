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
 * How a name compares with every other one.
 *
 * @param ranked From {@link rankValues}, over all measured names and not one page.
 * @returns undefined where nothing can be compared: every value is 0.
 */
export function standingOf(
  ranked: readonly NamedValue[],
  { name, value }: NamedValue,
): Standing | undefined {
  if (!ranked[0]?.value) return;
  const next = ranked.find((other) => other.name !== name);
  return {
    rank: ranked.findIndex((other) => other.value === value) + 1,
    ...(next && { nextName: next.name, nextValue: next.value }),
    ...(next && next.value > 0 && { foldOverNext: roundFold(value / next.value) }),
  };
}

/** To two decimals, or to one digit where that would turn a small fold into 0. */
function roundFold(fold: number): number {
  const rounded = Number(fold.toFixed(2));
  return rounded === 0 ? Number(fold.toPrecision(1)) : rounded;
}
