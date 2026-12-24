/**
 * @fileoverview The one gene a name means, for a tool that can't go on without it.
 * @module services/vocabulary/one-gene
 */

import { notFound, validationError } from '@cyanheads/mcp-ts-core/errors';
import { oneOf } from '@/utils/word-lists.js';
import { describeShared, resolveGenes } from './gene-resolver.js';
import type { ResolvedGene, Snapshot } from './types.js';

/**
 * @throws {McpError} `gene_ambiguous` when the name fits several genes, `gene_not_found`
 *   when it fits none, or too many to list.
 */
export function requireGene(snapshot: Snapshot, input: string): ResolvedGene {
  const { candidates, genes, notFound: missed } = resolveGenes(snapshot, [input]);
  const [gene] = genes;
  if (gene) return gene;

  const [candidate] = candidates;
  if (candidate) {
    const { matchedBy, matches } = candidate;
    const listed = matches.map(({ ensemblId, symbol }) => `${symbol} (${ensemblId})`);
    throw validationError(`"${input}" names ${matches.length} genes: ${listed.join(', ')}.`, {
      reason: 'gene_ambiguous',
      input,
      matched_by: matchedBy,
      matches: matches.map(({ symbol, ensemblId, description }) => ({
        symbol,
        ensembl_id: ensemblId,
        description,
      })),
    });
  }

  const nearest = missed.flatMap((miss) => miss.nearest);
  throw notFound(
    missed.some(({ sharedBy }) => sharedBy !== undefined)
      ? describeShared(missed)
      : `The Human Protein Atlas lists no gene under "${input}".${nearest.length > 0 ? ` Did you mean ${oneOf.format(nearest)}?` : ''}`,
    { reason: 'gene_not_found', input, nearest },
  );
}
