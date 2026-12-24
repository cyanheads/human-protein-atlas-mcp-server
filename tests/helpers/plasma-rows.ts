/**
 * @fileoverview The plasma file with all 72 conditions in it, for tests that need the
 * whole list, a disease without healthy controls, or two platforms in one answer. The
 * rows are HPA's, release 26.0.
 *
 * | Gene | What it has |
 * |:--|:--|
 * | CRHR1 | against healthy people, one row in each of the 59 conditions compared with them; against all others, the 13 conditions that weren't, and ovarian cancer |
 * | PAEP, MUC16, HAGH, GFAP | ovarian cancer on Olink under all three comparisons, all but HAGH on SomaScan too |
 * | MUC16, GFAP, ALB | Parkinson's disease, which has no healthy comparison |
 * | ALB, GAA, IDH1, PINX1 | SomaScan alone |
 *
 * Human Protein Atlas (v26.proteinatlas.org), CC BY 4.0.
 *
 * @module tests/helpers/plasma-rows
 */

import { readFileSync } from 'node:fs';
import { dataFile } from './data-files.js';

/** By gene, Ensembl ID, and assay, which begin each of its rows. */
const ROWS = JSON.parse(
  readFileSync(new URL('../fixtures/plasma-rows.json', import.meta.url), 'utf8'),
) as Readonly<Record<string, readonly string[]>>;

/** The rows of `dataFile('blood_pea_disease_de')`, then the ones above. */
export const PLASMA_TSV = `${dataFile('blood_pea_disease_de')}${Object.entries(ROWS)
  .flatMap(([assay, rows]) => rows.map((row) => `${assay}\t${row}\n`))
  .join('')}`;

/** The genes in it, by symbol. PINX1 is two genes of one name, read by one assay. */
export const PLASMA_GENES = {
  ALB: 'ENSG00000163631',
  CRHR1: 'ENSG00000120088',
  GFAP: 'ENSG00000131095',
  MUC16: 'ENSG00000181143',
  PAEP: 'ENSG00000122133',
  PINX1: ['ENSG00000254093', 'ENSG00000258724'],
} as const;
