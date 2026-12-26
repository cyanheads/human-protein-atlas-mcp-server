/**
 * @fileoverview The one gene a name means, for a tool that can't go on without it.
 * @module services/vocabulary/one-gene
 */

import { notFound, validationError } from '@cyanheads/mcp-ts-core/errors';
import { oneOf } from '@/utils/word-lists.js';
import { areMatchesIndistinguishable, describeShared, resolveGenes } from './gene-resolver.js';
import type { ResolvedGene, Snapshot } from './types.js';

/**
 * @throws {McpError} `gene_ambiguous` when the name fits several genes, `gene_not_found`
 *   when it fits none, or too many to list.
 */
export function requireGene(snapshot: Snapshot, input: string): ResolvedGene {
  const { candidates, genes, notFound: missed } = resolveGenes(snapshot, [input], { split: false });
  const [gene] = genes;
  if (gene) return gene;

  const [candidate] = candidates;
  if (candidate) {
    const { matchedBy, matches } = candidate;
    const listed = matches.map(({ ensemblId, symbol, uniprot }) =>
      uniprot.length > 0
        ? `${symbol} (${ensemblId}, UniProt ${uniprot.join(', ')})`
        : `${symbol} (${ensemblId})`,
    );
    const indistinguishable = areMatchesIndistinguishable(matches)
      ? ' HPA does not tell these records apart.'
      : '';
    throw validationError(
      `"${input}" names ${matches.length} genes: ${listed.join(', ')}.${indistinguishable}`,
      {
        reason: 'gene_ambiguous',
        input,
        matched_by: matchedBy,
        matches: matches.map(({ symbol, ensemblId, uniprot, description }) => ({
          symbol,
          ensembl_id: ensemblId,
          uniprot: [...uniprot],
          description,
        })),
      },
    );
  }

  const nearest = missed.flatMap((miss) => miss.nearest);
  throw notFound(
    missed.some(({ sharedBy }) => sharedBy !== undefined)
      ? describeShared(missed)
      : `The Human Protein Atlas lists no gene under "${input}".${nearest.length > 0 ? ` Did you mean ${oneOf.format(nearest)}?` : ''}`,
    { reason: 'gene_not_found', input, nearest },
  );
}
