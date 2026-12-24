/**
 * @fileoverview What HPA holds on ALB, CEACAM5, and OR4F5 in cancer, whole: survival
 * in all 31 cohorts, protein in the 11 CPTAC cancers, and staining in the 20 of the
 * tissue atlas with each antibody. The values are HPA's, release 26.0. It has no
 * result at all for OR4F5.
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

const CANCERS = [
  'breast cancer',
  'carcinoid',
  'cervical cancer',
  'colorectal cancer',
  'endometrial cancer',
  'glioma',
  'head and neck cancer',
  'liver cancer',
  'lung cancer',
  'lymphoma',
  'melanoma',
  'ovarian cancer',
  'pancreatic cancer',
  'prostate cancer',
  'renal cancer',
  'skin cancer',
  'stomach cancer',
  'testis cancer',
  'thyroid cancer',
  'urothelial cancer',
] as const;

/**
 * What each antibody showed in tumors: patients with high, medium, low, and no
 * staining, in the order of `CANCERS`.
 */
const TUMORS_BY_ANTIBODY = {
  CEACAM5: {
    CAB000021:
      '0/0/0/11 0/0/0/4 3/3/4/1 6/4/0/0 1/1/3/4 0/0/0/12 1/0/2/1 1/0/1/5 5/2/3/1 0/0/0/12 0/0/0/12 1/0/2/7 4/3/3/1 0/0/0/11 0/0/0/10 0/0/3/8 6/2/2/1 0/0/0/12 0/0/0/4 4/0/4/4',
    CAB000022:
      '6/4/2/0 0/1/2/1 5/4/2/1 11/1/0/0 0/7/0/5 0/0/0/12 1/1/0/2 4/4/2/1 7/0/0/2 0/1/0/11 0/2/3/7 5/1/2/4 7/1/2/0 0/2/6/2 0/0/0/12 0/2/0/9 8/1/2/1 0/1/1/10 0/2/0/2 1/3/3/5',
    HPA011041:
      '0/2/1/9 0/0/0/4 0/0/1/11 0/3/0/9 0/0/0/11 0/0/0/12 0/0/0/4 0/1/1/9 2/1/3/6 0/0/0/12 0/0/0/11 0/1/1/9 0/0/8/4 0/0/0/12 0/0/0/12 0/0/0/12 0/0/5/6 0/0/0/12 0/0/0/3 0/0/0/10',
    HPA019758:
      '1/0/4/7 1/0/1/2 4/2/0/6 11/0/0/0 0/1/1/10 0/0/0/12 0/1/0/3 1/1/0/9 3/2/2/2 0/0/0/12 0/0/0/10 4/0/1/7 4/1/2/3 0/0/0/12 0/0/0/12 0/1/2/8 7/1/1/3 0/0/0/11 0/0/0/4 0/4/0/8',
  },
  ALB: {
    CAB006262:
      '2/5/3/1 0/1/3/0 0/3/6/2 0/1/5/4 0/9/1/1 0/3/3/4 0/1/1/1 0/2/7/3 0/1/4/6 0/1/6/4 0/1/2/7 0/4/3/3 0/3/4/4 1/4/6/1 1/8/2/0 0/3/1/8 0/3/3/5 0/7/2/2 0/4/0/0 0/5/6/1',
    HPA031024:
      '0/6/4/0 1/2/0/1 0/6/0/5 0/8/3/1 0/7/2/1 0/2/0/9 0/2/1/0 0/9/3/0 0/8/3/1 0/0/2/10 0/9/3/0 0/4/7/1 0/7/1/2 0/9/0/2 1/8/1/0 0/6/3/0 0/1/4/6 0/9/2/0 0/2/0/1 0/7/3/2',
    HPA031025:
      '2/5/0/3 0/2/1/1 1/2/1/7 1/7/3/1 1/2/6/1 0/2/2/7 0/1/2/1 0/8/2/2 0/5/6/1 0/1/1/10 0/3/4/5 0/4/4/4 0/8/2/0 1/3/4/2 3/4/2/1 0/2/4/4 0/2/1/7 2/7/0/3 0/0/3/1 1/3/6/2',
  },
} as const;
type StainedGene = keyof typeof TUMORS_BY_ANTIBODY;

/** The antibody whose counts HPA publishes for the gene. The file doesn't name it. */
const PUBLISHED: Readonly<Record<StainedGene, string>> = {
  CEACAM5: 'CAB000021',
  ALB: 'HPA031024',
};

const tumorsOf = (gene: StainedGene): [antibody: string, patients: (readonly string[])[]][] =>
  Object.entries(TUMORS_BY_ANTIBODY[gene]).map(([antibody, patients]) => [
    antibody,
    patients.split(' ').map((levels) => levels.split('/')),
  ]);

/** HPA's verdicts on the staining. It calls the other five `enhanced`. */
const SUPPORTED = ['HPA011041', 'CAB006262'];

/** The gene's XML record, cut down to its tumor counts. HPA leaves out a level without patients. */
export const tumorRecordXml = (gene: StainedGene): string => {
  const levels = (counts: readonly string[]) =>
    ['high', 'medium', 'low', 'not detected']
      .map((level, index) => [level, counts[index]])
      .filter(([, count]) => count !== '0')
      .map(([level, count]) => `<level type="staining" count="${count}">${level}</level>`)
      .join('');
  const antibodies = tumorsOf(gene).map(
    ([id, patients]) => `<antibody id="${id}">
<tissueExpression assayType="tissue"><verification type="validation">${SUPPORTED.includes(id) ? 'supported' : 'enhanced'}</verification></tissueExpression>
<tissueExpression assayType="cancer">${patients
      .map(
        (counts, index) =>
          `<data><tissue>${CANCERS[index]?.replace(/^./, (first) => first.toUpperCase())}</tissue><tissueCell><cellType>Tumor cells</cellType>${levels(counts)}</tissueCell></data>`,
      )
      .join('\n')}</tissueExpression></antibody>`,
  );
  return `<proteinAtlas><entry version="26"><name>${gene}</name><identifier id="${GENE_IDS[gene]}" db="Ensembl"/>${antibodies.join('\n')}</entry></proteinAtlas>`;
};

/** The file `cancer_data`. */
export const STAINING_TSV = lines(
  'Gene\tGene name\tCancer\tHigh\tMedium\tLow\tNot detected',
  (['CEACAM5', 'ALB'] as const).flatMap((gene) =>
    tumorsOf(gene)
      .filter(([antibody]) => antibody === PUBLISHED[gene])
      .flatMap(([, patients]) =>
        patients.map((counts, index) =>
          [GENE_IDS[gene], gene, CANCERS[index], ...counts].join('\t'),
        ),
      ),
  ),
);
