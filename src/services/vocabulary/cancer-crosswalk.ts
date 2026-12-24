/**
 * @fileoverview The cancers of HPA's staining data with the labels its other cancer
 * datasets use, written by hand. Building a snapshot checks every label.
 * @module services/vocabulary/cancer-crosswalk
 */

import type { CptacLabel, TcgaLabel } from './types.js';

export interface CancerCrosswalkEntry {
  /** Everyday names for exactly this cancer. */
  readonly aliases?: readonly string[];
  readonly cptac: readonly CptacLabel[];
  readonly plain: string;
  readonly tcga: readonly TcgaLabel[];
}

const tcga = (label: string): TcgaLabel => ({ label, validated: false });
/** A label with a validation cohort beside TCGA. */
const validated = (label: string): TcgaLabel => ({ label, validated: true });
const cptac = (label: string, file: string): CptacLabel => ({ label, file });

/** In HPA's order. An empty list means the dataset doesn't cover the cancer. */
export const CANCERS: readonly CancerCrosswalkEntry[] = [
  { plain: 'breast cancer', tcga: [validated('Breast Invasive Carcinoma')], cptac: [] },
  { plain: 'carcinoid', tcga: [], cptac: [] },
  {
    plain: 'cervical cancer',
    tcga: [tcga('Cervical Squamous Cell Carcinoma and Endocervical Adenocarcinoma')],
    cptac: [],
  },
  {
    plain: 'colorectal cancer',
    aliases: ['CRC', 'bowel cancer'],
    tcga: [validated('Colon Adenocarcinoma'), validated('Rectum Adenocarcinoma')],
    cptac: [cptac('Colon adenocarcinoma', 'Colon AC')],
  },
  {
    plain: 'endometrial cancer',
    tcga: [tcga('Uterine Corpus Endometrial Carcinoma')],
    cptac: [
      cptac('Uterine Corpus Endometrial Carcinoma', 'Uterine CEC'),
      cptac('Endometrioid adenocarcinoma', 'Endometrioid AC'),
    ],
  },
  {
    plain: 'glioma',
    tcga: [validated('Glioblastoma Multiforme')],
    cptac: [cptac('Glioblastoma multiforme', 'Glioblastoma')],
  },
  {
    plain: 'head and neck cancer',
    tcga: [tcga('Head and Neck Squamous Cell Carcinoma')],
    cptac: [cptac('Head and Neck Squamous Cell Carcinoma', 'Head and Neck SQCC')],
  },
  {
    plain: 'liver cancer',
    tcga: [validated('Liver Hepatocellular Carcinoma')],
    cptac: [cptac('Liver hepatocellular carcinoma', 'Liver HC')],
  },
  {
    plain: 'lung cancer',
    tcga: [validated('Lung Adenocarcinoma'), validated('Lung Squamous Cell Carcinoma')],
    cptac: [
      cptac('Lung adenocarcinoma', 'Lung AC'),
      cptac('Lung Squamous Cell Carcinoma', 'Lung SQCC'),
    ],
  },
  { plain: 'lymphoma', tcga: [], cptac: [] },
  { plain: 'melanoma', tcga: [tcga('Skin Cutaneous Melanoma')], cptac: [] },
  {
    plain: 'ovarian cancer',
    tcga: [validated('Ovary Serous Cystadenocarcinoma')],
    cptac: [cptac('Ovary Serous Cystadenocarcinoma', 'Ovary SC')],
  },
  {
    plain: 'pancreatic cancer',
    tcga: [validated('Pancreatic Adenocarcinoma')],
    cptac: [cptac('Pancreatic ductal adenocarcinoma', 'Pancreatic DAC')],
  },
  { plain: 'prostate cancer', tcga: [tcga('Prostate Adenocarcinoma')], cptac: [] },
  {
    plain: 'renal cancer',
    aliases: ['kidney cancer'],
    tcga: [
      tcga('Kidney Chromophobe'),
      validated('Kidney Renal Clear Cell Carcinoma'),
      tcga('Kidney Renal Papillary Cell Carcinoma'),
    ],
    cptac: [cptac('Renal cell carcinoma', 'Renal cell carcinoma')],
  },
  { plain: 'skin cancer', tcga: [], cptac: [] },
  {
    plain: 'stomach cancer',
    aliases: ['gastric cancer'],
    tcga: [tcga('Stomach Adenocarcinoma')],
    cptac: [],
  },
  {
    plain: 'testis cancer',
    aliases: ['testicular cancer'],
    tcga: [tcga('Testicular Germ Cell Tumor')],
    cptac: [],
  },
  { plain: 'thyroid cancer', tcga: [tcga('Thyroid Carcinoma')], cptac: [] },
  {
    plain: 'urothelial cancer',
    aliases: ['bladder cancer'],
    tcga: [tcga('Bladder Urothelial Carcinoma')],
    cptac: [],
  },
];

/** Other names of one label: TCGA's study code, and everyday names for exactly that tumor. */
export const LABEL_ALIASES: readonly (readonly [label: string, aliases: readonly string[]])[] = [
  ['Bladder Urothelial Carcinoma', ['BLCA']],
  ['Breast Invasive Carcinoma', ['BRCA']],
  ['Cervical Squamous Cell Carcinoma and Endocervical Adenocarcinoma', ['CESC']],
  ['Colon Adenocarcinoma', ['COAD', 'colon cancer']],
  ['Glioblastoma Multiforme', ['GBM', 'glioblastoma']],
  ['Head and Neck Squamous Cell Carcinoma', ['HNSC', 'HNSCC']],
  ['Kidney Chromophobe', ['KICH', 'chRCC', 'chromophobe renal cell carcinoma']],
  ['Kidney Renal Clear Cell Carcinoma', ['KIRC', 'ccRCC', 'clear cell renal cell carcinoma']],
  ['Kidney Renal Papillary Cell Carcinoma', ['KIRP', 'pRCC', 'papillary renal cell carcinoma']],
  ['Liver Hepatocellular Carcinoma', ['LIHC', 'HCC', 'hepatocellular carcinoma']],
  ['Lung Adenocarcinoma', ['LUAD']],
  ['Lung Squamous Cell Carcinoma', ['LUSC']],
  ['Ovary Serous Cystadenocarcinoma', ['OV']],
  ['Pancreatic Adenocarcinoma', ['PAAD']],
  ['Pancreatic ductal adenocarcinoma', ['PDAC']],
  ['Prostate Adenocarcinoma', ['PRAD']],
  ['Rectum Adenocarcinoma', ['READ', 'rectal cancer']],
  ['Renal cell carcinoma', ['RCC']],
  ['Skin Cutaneous Melanoma', ['SKCM']],
  ['Stomach Adenocarcinoma', ['STAD']],
  ['Testicular Germ Cell Tumor', ['TGCT']],
  ['Thyroid Carcinoma', ['THCA']],
  ['Uterine Corpus Endometrial Carcinoma', ['UCEC']],
];
