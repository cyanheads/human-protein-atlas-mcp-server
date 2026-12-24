/**
 * @fileoverview The one gene a name means, for a tool that can't go on without it.
 * @module services/vocabulary/one-gene
 */

import { notFound, validationError } from '@cyanheads/mcp-ts-core/errors';
import { resolveGenes } from './gene-resolver.js';
import type { ResolvedGene, Snapshot } from './types.js';

/** Genes listed in the message. All of them are in the error's data. */
const MAX_LISTED = 20;

const oneOf = new Intl.ListFormat('en', { type: 'disjunction' });

/** @throws {McpError} `gene_ambiguous` when the name fits several genes, `gene_not_found` when it fits none. */
export function requireGene(snapshot: Snapshot, input: string): ResolvedGene {
  const { candidates, genes, notFound: missed } = resolveGenes(snapshot, [input]);
  const [gene] = genes;
  if (gene) return gene;

  const [candidate] = candidates;
  if (candidate) {
    const { matchedBy, matches } = candidate;
    const listed = matches
      .slice(0, MAX_LISTED)
      .map(({ ensemblId, symbol }) => `${symbol} (${ensemblId})`);
    const more = matches.length - listed.length;
    throw validationError(
      `"${input}" names ${matches.length} genes: ${listed.join(', ')}${more > 0 ? `, and ${more} more in data.matches` : ''}.`,
      {
        reason: 'gene_ambiguous',
        input,
        matched_by: matchedBy,
        matches: matches.map(({ symbol, ensemblId, description }) => ({
          symbol,
          ensembl_id: ensemblId,
          description,
        })),
      },
    );
  }

  const nearest = missed.flatMap((miss) => miss.nearest);
  throw notFound(
    `The Human Protein Atlas has no record of "${input}".${nearest.length > 0 ? ` Did you mean ${oneOf.format(nearest)}?` : ''}`,
    { reason: 'gene_not_found', input, nearest },
  );
}
