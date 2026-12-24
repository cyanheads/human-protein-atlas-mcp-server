/**
 * @fileoverview Study names for all 26 TCGA codes in `rna_cell_line_tcga_comparison.tsv`,
 * kept separate from `CANCERS[].tcga` so HPA's 21-cancer search crosswalk stays exact.
 * @module services/cell-lines/tcga-studies
 */

import { fold } from '@/services/vocabulary/fold.js';

export interface TcgaStudy {
  readonly code: string;
  readonly name: string;
}

interface TcgaStudyEntry extends TcgaStudy {
  readonly aliases?: readonly string[];
}

/** All 26 TCGA cohorts present in HPA's cell-line tumor comparison dataset (release 26.0). */
export const TCGA_STUDIES: readonly TcgaStudyEntry[] = [
  { code: 'BLCA', name: 'Bladder Urothelial Carcinoma' },
  { code: 'BRCA', name: 'Breast Invasive Carcinoma' },
  { code: 'CESC', name: 'Cervical Squamous Cell Carcinoma and Endocervical Adenocarcinoma' },
  { code: 'CHOL', name: 'Cholangiocarcinoma' },
  { code: 'COAD', name: 'Colon Adenocarcinoma', aliases: ['colon cancer'] },
  { code: 'ESCA', name: 'Esophageal Carcinoma' },
  { code: 'GBM', name: 'Glioblastoma Multiforme', aliases: ['glioblastoma'] },
  { code: 'HNSC', name: 'Head and Neck Squamous Cell Carcinoma', aliases: ['HNSCC'] },
  {
    code: 'KICH',
    name: 'Kidney Chromophobe',
    aliases: ['chRCC', 'chromophobe renal cell carcinoma'],
  },
  {
    code: 'KIRC',
    name: 'Kidney Renal Clear Cell Carcinoma',
    aliases: ['ccRCC', 'clear cell renal cell carcinoma'],
  },
  {
    code: 'KIRP',
    name: 'Kidney Renal Papillary Cell Carcinoma',
    aliases: ['pRCC', 'papillary renal cell carcinoma'],
  },
  { code: 'LAML', name: 'Acute Myeloid Leukemia', aliases: ['AML', 'acute myeloid leukaemia'] },
  { code: 'LGG', name: 'Brain Lower Grade Glioma', aliases: ['lower grade glioma'] },
  {
    code: 'LIHC',
    name: 'Liver Hepatocellular Carcinoma',
    aliases: ['HCC', 'hepatocellular carcinoma'],
  },
  { code: 'LUAD', name: 'Lung Adenocarcinoma' },
  { code: 'LUSC', name: 'Lung Squamous Cell Carcinoma' },
  {
    code: 'OV',
    name: 'Ovary Serous Cystadenocarcinoma',
    aliases: ['Ovarian Serous Cystadenocarcinoma'],
  },
  { code: 'PAAD', name: 'Pancreatic Adenocarcinoma' },
  { code: 'PRAD', name: 'Prostate Adenocarcinoma' },
  { code: 'READ', name: 'Rectum Adenocarcinoma', aliases: ['rectal cancer'] },
  { code: 'SARC', name: 'Sarcoma' },
  { code: 'SKCM', name: 'Skin Cutaneous Melanoma' },
  { code: 'STAD', name: 'Stomach Adenocarcinoma' },
  {
    code: 'TGCT',
    name: 'Testicular Germ Cell Tumor',
    aliases: ['Testicular Germ Cell Tumors'],
  },
  { code: 'THCA', name: 'Thyroid Carcinoma' },
  { code: 'UCEC', name: 'Uterine Corpus Endometrial Carcinoma' },
];

const BY_CODE = new Map<string, TcgaStudy>(
  TCGA_STUDIES.map(({ code, name }) => [code, { code, name }]),
);

const BY_FOLDED = new Map<string, TcgaStudy>();
for (const entry of TCGA_STUDIES) {
  const study: TcgaStudy = { code: entry.code, name: entry.name };
  BY_FOLDED.set(fold(entry.code), study);
  BY_FOLDED.set(fold(entry.name), study);
  for (const alias of entry.aliases ?? []) {
    const key = fold(alias);
    if (!BY_FOLDED.has(key)) BY_FOLDED.set(key, study);
  }
}

/** Full TCGA study name for a code, or the code itself if a newer release adds an unknown one. */
export const tcgaStudyName = (code: string): string => BY_CODE.get(code)?.name ?? code;

/** Resolves a TCGA study code (case-insensitive), full study name, or unambiguous alias. */
export function resolveTcgaStudy(input: string): TcgaStudy | undefined {
  const trimmed = input.trim();
  if (trimmed === '') return;
  return BY_CODE.get(trimmed.toUpperCase()) ?? BY_FOLDED.get(fold(trimmed));
}
