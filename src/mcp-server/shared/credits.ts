/**
 * @fileoverview The credit line each response carries, by the data in it, and the
 * versioned page to cite.
 * @module mcp-server/shared/credits
 */

import type { Source } from '@/services/vocabulary/sources.js';
import type { ReleaseId } from '@/services/vocabulary/types.js';

/** Data with a credit of its own beside HPA's. */
export type CreditKey =
  | Source
  | 'cell_line_tcga'
  | 'cell_pictures'
  | 'partners'
  | 'plasma'
  | 'protein_classes'
  | 'subcellular'
  | 'survival'
  | 'tumor_vs_normal';

const SUBCELLULAR = 'Subcellular data: Thul PJ et al., Science 2017, doi:10.1126/science.aal3321.';
const SINGLE_CELL =
  'Single-cell data: Karlsson M et al., Sci Adv 2021, doi:10.1126/sciadv.abh2169. Built from public datasets including Tabula Sapiens; see its data policy.';
const TCGA =
  'Cancer RNA and survival: Uhlen M et al., Science 2017, doi:10.1126/science.aan2507. Based on TCGA data.';
const IMMUNE = 'Immune cells: Uhlen M et al., Science 2019, doi:10.1126/science.aax9198.';
const GTEX = 'Includes GTEx v8, which is not the most current GTEx release: gtexportal.org.';

/** Keyed by data, in the order the sentences appear. Data with no entry needs HPA's credit alone. */
const CREDITS: ReadonlyMap<CreditKey, string> = new Map<CreditKey, string>([
  ['tissue_rna', GTEX],
  ['tissue_rna_gtex', GTEX],
  ['tissue_rna_fantom', 'Includes FANTOM5 data, CC BY 4.0.'],
  ['cell_type_rna', SINGLE_CELL],
  ['cell_type_group_rna', SINGLE_CELL],
  ['brain_cell_type_rna', SINGLE_CELL],
  [
    'brain_region_rna',
    'Brain regions: Sjöstedt E et al., Science 2020, doi:10.1126/science.aay5947.',
  ],
  ['immune_cell_rna', IMMUNE],
  ['immune_lineage_rna', IMMUNE],
  [
    'cell_line_rna',
    'Cell lines: Jin H et al., Nat Commun 2023, doi:10.1038/s41467-023-41132-w. Includes DepMap data.',
  ],
  ['cell_line_tcga', 'Cell line tumor comparisons are based on TCGA data.'],
  ['subcellular', SUBCELLULAR],
  ['cell_pictures', SUBCELLULAR],
  ['cancer_rna', TCGA],
  ['survival', TCGA],
  ['tumor_vs_normal', 'Tumor against normal tissue: CPTAC, CC BY 4.0.'],
  [
    'plasma',
    'Plasma disease profiles: Álvez MB et al., Science 2025, doi:10.1126/science.adx2678.',
  ],
  [
    'protein_classes',
    'Protein classes include UniProt (CC BY 4.0), IUPHAR (CC BY-SA 4.0), TCDB (CC BY-SA 3.0), and TFClass data.',
  ],
  [
    'partners',
    'Partners come from IntAct, BioGRID (MIT), BioPlex, OpenCell, and RoseTTAFold2-PPI, named for each pair.',
  ],
]);

/** The versioned site HPA asks to be cited by: only the major version has an address. */
export const releaseHost = ({ version }: ReleaseId): string =>
  `v${version.split('.')[0]}.proteinatlas.org`;

/** HPA's credit and one sentence for each kind of data in the answer that has its own. */
export function creditLine(release: ReleaseId, keys: Iterable<CreditKey>): string {
  const present = new Set(keys);
  const added = new Set<string>();
  for (const [key, sentence] of CREDITS) if (present.has(key)) added.add(sentence);
  return [
    `Human Protein Atlas (${releaseHost(release)}), CC BY 4.0. Cite Uhlén M et al., Science 2015, doi:10.1126/science.1260419.`,
    ...added,
  ].join(' ');
}

/**
 * Address of a gene's page in the release.
 *
 * @param path A tab of the page, such as `tissue/pancreas`.
 */
export function genePageUrl(
  release: ReleaseId,
  gene: { ensemblId: string; symbol: string },
  path?: string,
): string {
  const page = `https://${releaseHost(release)}/${gene.ensemblId}-${encodeURIComponent(gene.symbol)}`;
  if (path === undefined) return page;
  // HPA writes a space in a path as a plus sign.
  return `${page}/${path
    .split('/')
    .map((part) => encodeURIComponent(part).replaceAll('%20', '+'))
    .join('/')}`;
}
