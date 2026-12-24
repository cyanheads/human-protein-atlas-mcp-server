/**
 * @fileoverview The genes one antibody detects, from the antibody lists of all genes.
 * @module services/vocabulary/antibody-targets
 */

import { fold } from './fold.js';
import { geneIndexOf } from './gene-index.js';
import type { GeneEntry, Snapshot } from './types.js';

/**
 * The other genes HPA reads an antibody for. Each is named so that it leads back to
 * one gene: by symbol, or by Ensembl ID where two genes share the symbol.
 */
export function otherTargets(
  snapshot: Snapshot,
  antibodyId: string,
  { ensemblId }: Pick<GeneEntry, 'ensemblId'>,
): string[] {
  const { antibodies, symbols } = geneIndexOf(snapshot);
  const isShared = (gene: GeneEntry) =>
    symbols.get(fold(gene.symbol)).filter(({ symbol }) => symbol === gene.symbol).length > 1;
  return antibodies
    .get(antibodyId)
    .filter((gene) => gene.ensemblId !== ensemblId)
    .map((gene) => (isShared(gene) ? gene.ensemblId : gene.symbol))
    .sort();
}
