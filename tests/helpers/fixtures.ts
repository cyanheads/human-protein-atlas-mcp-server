/**
 * @fileoverview Answers of the Human Protein Atlas, release 26.0, cut down to what
 * the tests read. What was kept is as it was sent, spaces at the end of a column
 * header included.
 *
 * Human Protein Atlas (v26.proteinatlas.org), CC BY 4.0.
 *
 * @module tests/helpers/fixtures
 */

import { readFileSync } from 'node:fs';
import type { SearchJsonRow } from '@/services/atlas/types.js';

const read = (path: string): Buffer =>
  readFileSync(new URL(`../fixtures/${path}`, import.meta.url));

const readText = (path: string): string => read(path).toString('utf8');

/** Ensembl IDs of the genes the fixtures cover. EGFR and TP53 have a record but no search row. */
export const GENE_IDS = {
  ALB: 'ENSG00000163631',
  CEACAM5: 'ENSG00000105388',
  CYP3A4: 'ENSG00000160868',
  EGFR: 'ENSG00000146648',
  OR4F5: 'ENSG00000186092',
  SLC30A8: 'ENSG00000164756',
  TP53: 'ENSG00000141510',
} as const;

/**
 * A gene's XML record.
 *
 * - `SLC30A8`: a multiplex panel, skin read in two samples, tumors with several samples.
 * - `EGFR`: focal planes of cilia and sperm, a western blot, two antibodies for one tissue.
 * - `TP53`: two multiplex panels for testis, cells with the protein knocked down.
 * - `OR4F5`: no antibody, so no picture.
 */
export const geneRecordXml = (gene: 'EGFR' | 'OR4F5' | 'SLC30A8' | 'TP53'): string =>
  readText(`records/${gene}.xml`);

/**
 * Search rows of ALB, CEACAM5, CYP3A4, OR4F5, and SLC30A8, in HPA's order. OR4F5
 * was only captured with 49 of the 369 headers.
 */
export const SEARCH_ROWS = JSON.parse(readText('search-rows.json')) as readonly SearchJsonRow[];

/** A release snapshot in its stored form, with the columns of `SEARCH_ROWS`. */
export const SNAPSHOT_JSON = readText('snapshot.json');

/** What HPA answers with status 404 for a gene it doesn't hold: plain text, labelled `text/html`. */
export const UNKNOWN_GENE_TEXT = readText('pages/unknown-gene.txt');

/** What HPA answers with status 404 for an address it doesn't have. */
export const NOT_FOUND_PAGE = readText('pages/not-found.html.txt');

/** JPEGs of 12,239 and 1,274 bytes. */
export const PICTURES = {
  /** `https://images.proteinatlas.org/ih_multiplex/76165/20467532_2C_3_6_3986_200x200.jpg` */
  multiplexCrop: new Uint8Array(read('pictures/multiplex-crop.jpg')),
  cellMedium: new Uint8Array(read('pictures/cell-yellow-medium.jpg')),
} as const;
