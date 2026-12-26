/**
 * @fileoverview Tests for how genes stand in the Markdown of an answer: their labels,
 * and the names that led to none or to several.
 * @module tests/shared/gene-tables.test
 */

import { describe, expect, it } from 'vitest';
import { geneLabels, unresolvedTables } from '@/mcp-server/shared/gene-tables.js';

describe('genes in a table', () => {
  const one = { symbol: 'MATR3', ensembl_id: 'ENSG00000015479' };
  const other = { symbol: 'MATR3', ensembl_id: 'ENSG00000280987' };
  const third = { symbol: 'ALB', ensembl_id: 'ENSG00000163631' };

  it('are labelled by symbol, with the ID where two share it', () => {
    const label = geneLabels([one, third, other]);
    expect([one, third, other].map(label)).toEqual([
      'MATR3 (ENSG00000015479)',
      'ALB',
      'MATR3 (ENSG00000280987)',
    ]);
  });

  it('that were not chosen have a row for each match', () => {
    const written = unresolvedTables({
      candidates: [
        {
          input: 'matr3',
          matched_by: 'symbol',
          matches: [
            { ...one, uniprot: ['P43243'], description: 'Matrin 3' },
            { ...other, uniprot: [], description: 'Matrin 3' },
          ],
        },
      ],
      not_found: [{ input: 'ALBB', nearest: ['ALB', 'ALPP'] }],
    });
    expect(written).toBe(
      [
        '## Names that fit several genes',
        '',
        '| Requested name | Matched by | Symbol | Ensembl ID | UniProt | Description |',
        '| :-- | :-- | :-- | :-- | :-- | :-- |',
        '| matr3 | symbol | MATR3 | ENSG00000015479 | P43243 | Matrin 3 |',
        '| matr3 | symbol | MATR3 | ENSG00000280987 |  | Matrin 3 |',
        '',
        '## Names without a gene',
        '',
        '| Requested name | Similar symbols |',
        '| :-- | :-- |',
        '| ALBB | ALB; ALPP |',
      ].join('\n'),
    );
    const noUniprot = unresolvedTables({
      candidates: [
        {
          input: 'polr2j3',
          matched_by: 'symbol',
          matches: [one, other].map((gene) => ({ ...gene, uniprot: [], description: 'Matrin 3' })),
        },
      ],
      not_found: [],
    });
    expect(noUniprot).not.toContain('| UniProt |');
    expect(unresolvedTables({ candidates: [], not_found: [] })).toBe('');
  });
});
