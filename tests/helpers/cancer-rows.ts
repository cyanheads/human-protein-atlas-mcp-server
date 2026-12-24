/**
 * @fileoverview What HPA holds on ALB, CEACAM5, and OR4F5 in cancer, whole: survival
 * in all 31 cohorts, protein in the 11 CPTAC cancers, and staining in the 20 of the
 * tissue atlas. The values are HPA's, release 26.0. It has no result at all for OR4F5.
 *
 * Human Protein Atlas (v26.proteinatlas.org), CC BY 4.0.
 *
 * @module tests/helpers/cancer-rows
 */

import type { ColumnValue, PrognosticValue, SearchJsonRow } from '@/services/atlas/types.js';
import { atlasRow } from './atlas-rows.js';
import { BUNDLED_SNAPSHOT } from './bundled-snapshot.js';
import type { SearchTable } from './fake-atlas.js';
import { GENE_IDS } from './fixtures.js';

/** A survival result as HPA sends it: tested, with p at 0.001 or above. */
export const unprognostic = (p: string): PrognosticValue => ({
  'prognostic type': '',
  prognostic: 'unprognostic',
  is_prognostic: false,
  p_val: p,
});

/** A survival result as HPA sends it, with p below 0.001. */
export const prognostic = (
  direction: 'favorable' | 'unfavorable',
  strength: 'potential' | 'validated',
  p: string,
): PrognosticValue => ({
  'prognostic type': direction,
  prognostic: `${strength} prognostic`,
  is_prognostic: true,
  p_val: p,
});

/** Such as `Colon Adenocarcinoma (TCGA)`. */
export const survivalHeader = (cohort: string): string => `Cancer prognostics - ${cohort}`;

type Cells = Readonly<Record<string, ColumnValue>>;

const survival = (cells: Cells): Cells =>
  Object.fromEntries(Object.entries(cells).map(([cohort, cell]) => [survivalHeader(cohort), cell]));

/** The cohorts that `SEARCH_ROWS` lacks. The rows there have the other seven. */
const CEACAM5 = survival({
  'Bladder Urothelial Carcinoma (TCGA)': unprognostic('1.28e-1'),
  'Breast Invasive Carcinoma (TCGA)': unprognostic('1.24e-2'),
  'Breast Invasive Carcinoma (validation)': unprognostic('3.30e-1'),
  'Cervical Squamous Cell Carcinoma and Endocervical Adenocarcinoma (TCGA)':
    unprognostic('1.37e-1'),
  'Glioblastoma Multiforme (TCGA)': null,
  'Glioblastoma Multiforme (validation)': null,
  'Head and Neck Squamous Cell Carcinoma (TCGA)': unprognostic('4.29e-3'),
  'Kidney Renal Clear Cell Carcinoma (TCGA)': null,
  'Kidney Renal Clear Cell Carcinoma (validation)': null,
  'Kidney Renal Papillary Cell Carcinoma (TCGA)': null,
  'Lung Adenocarcinoma (TCGA)': unprognostic('4.91e-1'),
  'Lung Adenocarcinoma (validation)': unprognostic('8.67e-2'),
  'Lung Squamous Cell Carcinoma (TCGA)': unprognostic('1.84e-1'),
  'Lung Squamous Cell Carcinoma (validation)': unprognostic('1.11e-1'),
  'Ovary Serous Cystadenocarcinoma (TCGA)': null,
  'Ovary Serous Cystadenocarcinoma (validation)': unprognostic('4.32e-2'),
  'Prostate Adenocarcinoma (TCGA)': unprognostic('3.76e-1'),
  'Rectum Adenocarcinoma (TCGA)': unprognostic('8.05e-2'),
  'Rectum Adenocarcinoma (validation)': unprognostic('2.00e-2'),
  'Skin Cutaneous Melanoma (TCGA)': unprognostic('2.82e-1'),
  'Stomach Adenocarcinoma (TCGA)': unprognostic('4.32e-1'),
  'Testicular Germ Cell Tumor (TCGA)': unprognostic('1.44e-1'),
  'Thyroid Carcinoma (TCGA)': null,
  'Uterine Corpus Endometrial Carcinoma (TCGA)': unprognostic('1.31e-1'),
});

const ALB = survival({
  'Bladder Urothelial Carcinoma (TCGA)': unprognostic('6.95e-3'),
  'Breast Invasive Carcinoma (TCGA)': unprognostic('2.77e-1'),
  'Breast Invasive Carcinoma (validation)': unprognostic('7.30e-2'),
  'Cervical Squamous Cell Carcinoma and Endocervical Adenocarcinoma (TCGA)':
    unprognostic('6.46e-2'),
  'Glioblastoma Multiforme (TCGA)': null,
  'Glioblastoma Multiforme (validation)': null,
  'Head and Neck Squamous Cell Carcinoma (TCGA)': null,
  'Kidney Renal Clear Cell Carcinoma (TCGA)': prognostic('favorable', 'validated', '3.80e-4'),
  'Kidney Renal Clear Cell Carcinoma (validation)': prognostic('favorable', 'validated', '3.74e-4'),
  'Kidney Renal Papillary Cell Carcinoma (TCGA)': unprognostic('2.18e-1'),
  'Lung Adenocarcinoma (TCGA)': unprognostic('1.17e-2'),
  'Lung Adenocarcinoma (validation)': unprognostic('7.56e-2'),
  'Lung Squamous Cell Carcinoma (TCGA)': unprognostic('2.47e-1'),
  'Lung Squamous Cell Carcinoma (validation)': unprognostic('3.17e-1'),
  'Ovary Serous Cystadenocarcinoma (TCGA)': null,
  'Ovary Serous Cystadenocarcinoma (validation)': null,
  'Prostate Adenocarcinoma (TCGA)': unprognostic('3.58e-2'),
  'Rectum Adenocarcinoma (TCGA)': unprognostic('2.35e-1'),
  'Rectum Adenocarcinoma (validation)': null,
  'Skin Cutaneous Melanoma (TCGA)': unprognostic('3.31e-1'),
  'Stomach Adenocarcinoma (TCGA)': unprognostic('1.95e-3'),
  'Testicular Germ Cell Tumor (TCGA)': unprognostic('5.35e-2'),
  'Thyroid Carcinoma (TCGA)': unprognostic('1.69e-3'),
  'Uterine Corpus Endometrial Carcinoma (TCGA)': unprognostic('2.59e-1'),
});

const SURVIVAL_HEADERS = [...BUNDLED_SNAPSHOT.columns.values()]
  .flat()
  .filter((header) => header.startsWith(survivalHeader('')));

const CELLS: Readonly<Record<'ALB' | 'CEACAM5' | 'OR4F5', Cells>> = {
  ALB,
  CEACAM5,
  OR4F5: Object.fromEntries(SURVIVAL_HEADERS.map((header) => [header, null])),
};

/** The search row of a gene with every survival cohort, and some cells changed. */
export const cancerRow = (symbol: keyof typeof CELLS, changes: Cells = {}): SearchJsonRow =>
  atlasRow(symbol, { ...CELLS[symbol], ...changes });

/** Answers searches of the package's own snapshot. */
export const CANCER_TABLE: SearchTable = {
  columns: BUNDLED_SNAPSHOT.columns,
  rows: (['ALB', 'CEACAM5', 'OR4F5'] as const).map((symbol) => cancerRow(symbol)),
};

// ── The two files ───────────────────────────────────────────────────────

const lines = (header: string, rows: readonly string[]) => `${[header, ...rows].join('\n')}\n`;

/** Label, p, and fold change, by gene. */
const CPTAC = {
  CEACAM5: [
    ['Uterine CEC', '1', '0.871098'],
    ['Pancreatic DAC', '0.0000000000134083776287961', '1.21883'],
    ['Lung SQCC', '1', '0.38087'],
    ['Lung AC', '0.0171002799941248', '0.684313'],
    ['Head and Neck SQCC', '0.0221171721145707', '-0.726367'],
    ['Endometrioid AC', '1', '0.893789'],
    ['Colon AC', '0.00000000000000826427650874991', '1.03628'],
  ],
  ALB: [
    ['Uterine CEC', '0.0000870463546155618', '-0.780616'],
    ['Renal cell carcinoma', '1', '0.165577'],
    ['Pancreatic DAC', '0.00506089522564245', '0.333519'],
    ['Ovary SC', '0.00187199226734764', '-0.956086'],
    ['Lung SQCC', '1.61387320309082e-30', '-1.15953'],
    ['Lung AC', '2.67548338772306e-29', '-1.01337'],
    ['Liver HC', '1', '0.0827121'],
    ['Head and Neck SQCC', '1.85080300652249e-18', '-1.09637'],
    ['Glioblastoma', '0.0022197688911959', '1.52068'],
    ['Endometrioid AC', '0.000000000000132179858952974', '-0.951839'],
    ['Colon AC', '2.70915843676885e-16', '-1.1599'],
  ],
} as const;

/** The file `cancer_cptac`. */
export const CPTAC_TSV = lines(
  'Cancer\tGene\tGene name\tpval_adj\tlogFC',
  (['CEACAM5', 'ALB'] as const).flatMap((gene) =>
    CPTAC[gene].map(([cancer, p, change]) => [cancer, GENE_IDS[gene], gene, p, change].join('\t')),
  ),
);

/** Patients with high, medium, low, and no staining, by cancer, for CEACAM5 and for ALB. */
const STAINING = [
  ['breast cancer', [0, 0, 0, 11], [0, 6, 4, 0]],
  ['carcinoid', [0, 0, 0, 4], [1, 2, 0, 1]],
  ['cervical cancer', [3, 3, 4, 1], [0, 6, 0, 5]],
  ['colorectal cancer', [6, 4, 0, 0], [0, 8, 3, 1]],
  ['endometrial cancer', [1, 1, 3, 4], [0, 7, 2, 1]],
  ['glioma', [0, 0, 0, 12], [0, 2, 0, 9]],
  ['head and neck cancer', [1, 0, 2, 1], [0, 2, 1, 0]],
  ['liver cancer', [1, 0, 1, 5], [0, 9, 3, 0]],
  ['lung cancer', [5, 2, 3, 1], [0, 8, 3, 1]],
  ['lymphoma', [0, 0, 0, 12], [0, 0, 2, 10]],
  ['melanoma', [0, 0, 0, 12], [0, 9, 3, 0]],
  ['ovarian cancer', [1, 0, 2, 7], [0, 4, 7, 1]],
  ['pancreatic cancer', [4, 3, 3, 1], [0, 7, 1, 2]],
  ['prostate cancer', [0, 0, 0, 11], [0, 9, 0, 2]],
  ['renal cancer', [0, 0, 0, 10], [1, 8, 1, 0]],
  ['skin cancer', [0, 0, 3, 8], [0, 6, 3, 0]],
  ['stomach cancer', [6, 2, 2, 1], [0, 1, 4, 6]],
  ['testis cancer', [0, 0, 0, 12], [0, 9, 2, 0]],
  ['thyroid cancer', [0, 0, 0, 4], [0, 2, 0, 1]],
  ['urothelial cancer', [4, 0, 4, 4], [0, 7, 3, 2]],
] as const;

/** The file `cancer_data`. */
export const STAINING_TSV = lines(
  'Gene\tGene name\tCancer\tHigh\tMedium\tLow\tNot detected',
  (['CEACAM5', 'ALB'] as const).flatMap((gene, column) =>
    STAINING.map(([cancer, ...patients]) =>
      [GENE_IDS[gene], gene, cancer, ...(patients[column] ?? [])].join('\t'),
    ),
  ),
);
