/**
 * @fileoverview How far apart two spellings are.
 * @module services/vocabulary/edit-distance
 */

/** Insertions, deletions, and substitutions between two texts, or undefined when there are more than `max`. */
export function editDistance(a: string, b: string, max: number): number | undefined {
  if (Math.abs(a.length - b.length) > max) return;
  let previous = Array.from({ length: b.length + 1 }, (_, column) => column);
  for (let row = 1; row <= a.length; row++) {
    const current = [row];
    let smallest = row;
    for (let column = 1; column <= b.length; column++) {
      const cost = Math.min(
        (previous[column] ?? 0) + 1,
        (current[column - 1] ?? 0) + 1,
        (previous[column - 1] ?? 0) + (a[row - 1] === b[column - 1] ? 0 : 1),
      );
      current.push(cost);
      if (cost < smallest) smallest = cost;
    }
    if (smallest > max) return;
    previous = current;
  }
  const distance = previous[b.length] ?? 0;
  return distance <= max ? distance : undefined;
}
