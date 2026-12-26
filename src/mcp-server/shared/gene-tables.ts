/**
 * @fileoverview How the genes of an answer read in `content[]`: a label for each
 * row, and the requested names that led to no single gene.
 * @module mcp-server/shared/gene-tables
 */

import { sections, table, titled } from './render.js';
import type { UnresolvedGenes } from './schemas.js';

interface NamedGene {
  readonly ensembl_id: string;
  readonly symbol: string;
}

/** Labels rows by symbol, with the Ensembl ID beside one that two genes of the answer share. */
export function geneLabels(genes: readonly NamedGene[]): (gene: NamedGene) => string {
  const seen = new Set<string>();
  const shared = new Set<string>();
  for (const { symbol } of genes) (seen.has(symbol) ? shared : seen).add(symbol);
  return ({ symbol, ensembl_id }) => (shared.has(symbol) ? `${symbol} (${ensembl_id})` : symbol);
}

/** The `candidates` and `not_found` of an answer, blank when both are empty. */
export const unresolvedTables = ({ candidates, not_found }: UnresolvedGenes): string =>
  sections(
    titled(
      2,
      'Names that fit several genes',
      table(
        ['Requested name', 'Matched by', 'Symbol', 'Ensembl ID', 'UniProt', 'Description'],
        candidates.flatMap(({ input, matched_by, matches }) =>
          matches.map(({ symbol, ensembl_id, uniprot, description }) => [
            input,
            matched_by,
            symbol,
            ensembl_id,
            uniprot,
            description,
          ]),
        ),
      ),
    ),
    titled(
      2,
      'Names without a gene',
      table(
        ['Requested name', 'Similar symbols'],
        not_found.map(({ input, nearest }) => [input, nearest]),
      ),
    ),
  );
