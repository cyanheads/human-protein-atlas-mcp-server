/**
 * @fileoverview Tests for the disease a caller names among the 72 that HPA profiled in
 * plasma: the names people use, and what is said of a disease it didn't profile.
 * @module tests/services/plasma/disease-name.test
 */

import { beforeAll, describe, expect, it } from 'vitest';
import type { DiseaseReader } from '@/services/index/types.js';
import { requireDisease } from '@/services/plasma/disease-name.js';
import { closeReadersAfterEach, readerOf } from '../../helpers/data-files.js';
import { PLASMA_TSV } from '../../helpers/plasma-rows.js';

closeReadersAfterEach();

/** The list is read when the file is opened, so it outlives the reader. */
let reader: DiseaseReader;
beforeAll(async () => {
  reader = await readerOf('blood_pea_disease_de', PLASMA_TSV);
});

const missOf = (value: string): { message: string; nearest: unknown } => {
  try {
    throw new Error(`${value} was read as ${requireDisease(reader, value)}.`);
  } catch (error) {
    const { message, data } = error as Error & { data?: { nearest: unknown } };
    if (!data) throw error;
    return { message, nearest: data.nearest };
  }
};

describe('a disease HPA profiled', () => {
  it('is found by its own name, however it is written', () => {
    const names = reader.diseases.map(({ name }) => name);
    expect(names).toHaveLength(72);
    for (const name of names) {
      for (const typed of [
        name,
        ` ${name.toUpperCase()} `,
        name.replaceAll('-', '–'),
        name.replaceAll("'", '’'),
        name.normalize('NFD'),
      ]) {
        expect(requireDisease(reader, typed)).toBe(name);
      }
    }
  });

  it.each([
    ['Parkinson disease', "Parkinson's disease"],
    ['Sjögren’s syndrome', 'Sjögrens syndrome'],
    ['sjogrens syndrome', 'Sjögrens syndrome'],
    ['E. coli pyelonephritis', 'E.coli pyelonephritis'],
    ['ovarian cancers', 'Ovarian cancer'],
    ['bowel cancer', 'Colorectal cancer'],
    ['flu', 'Influenza'],
    ['NAFLD', 'MASLD'],
    ['non-alcoholic fatty liver disease', 'MASLD'],
    ['MASH', 'Nonalcoholic steatohepatitis'],
    ['NASH', 'Nonalcoholic steatohepatitis'],
    ['HCC', 'Hepatocellular cancer'],
    ['hepatocellular carcinoma', 'Hepatocellular cancer'],
    ['ALS', 'Amyotrophic Lateral Sclerosis'],
    ['SLE', 'Systemic lupus erythematosus'],
    ['RA', 'Rheumatoid arthritis'],
    ['AML', 'Acute myeloid leukemia'],
    ['CLL', 'Chronic lymphocytic leukemia'],
    ['DLBCL', 'Diffuse large B-cell lymphoma'],
    ['T2D', 'Type 2 diabetes'],
    ['T2DM', 'Type 2 diabetes'],
    ['AAA', 'Abdominal aortic aneurysm'],
    ['ACS', 'Acute coronary syndrome'],
    ['ARLD', 'Alcohol-related liver disease'],
    ['alcoholic liver disease', 'Alcohol-related liver disease'],
    ['CAD', 'Coronary artery disease'],
    ['CRC', 'Colorectal cancer'],
    ['DCIS', 'Breast ductal carcinoma in situ'],
    ['ductal carcinoma in situ', 'Breast ductal carcinoma in situ'],
    ['MS', 'Multiple sclerosis'],
    ['PsA', 'Psoriatic arthritis'],
    ['SSc', 'Systemic sclerosis'],
    ['TB', 'Tuberculosis'],
    ['gastric cancer', 'Stomach cancer'],
    ['multiple myeloma', 'Myeloma'],
  ])('is found by the name people use: %s', (typed, name) => {
    expect(requireDisease(reader, typed)).toBe(name);
  });
});

describe('a disease HPA did not profile', () => {
  it('is said to be unknown, which is not unchanged', () => {
    expect(missOf("Alzheimer's disease")).toEqual({
      nearest: [],
      message:
        "Alzheimer's disease is not among the 72 conditions HPA profiled. This says nothing about whether plasma proteins change in it. hpa_list_reference lists the conditions under topic diseases.",
    });
  });

  it.each([
    ['ovary cancer', ['Ovarian cancer']],
    ['lung adenocarcinoma', ['Lung cancer']],
    ['melanoma', ['Metastatic melanoma']],
    ['type 1 diabetes', ['Type 2 diabetes']],
    [
      'venous thromboembolism',
      [
        'Acute venous thromboembolism',
        'Previous venous thromboembolism',
        'Cerebral venous thrombosis',
      ],
    ],
    // One letter from HPA's spelling.
    ['pediatric CNS tumour', ['Pediatric CNS tumor']],
  ])('is offered the ones that could be meant: %s', (typed, nearest) => {
    expect(missOf(typed).nearest).toEqual(nearest);
  });

  it('is offered the one that holds a wider name', () => {
    const { message, nearest } = missOf('liver cancer');
    expect(nearest).toEqual(['Hepatocellular cancer']);
    expect(message).toContain(' Hepatocellular cancer is the one liver cancer HPA holds here. ');
  });

  it.each([
    [
      'leukaemia',
      ['Acute myeloid leukemia', 'Chronic lymphocytic leukemia'],
      'HPA holds two leukemias here: Acute myeloid leukemia and Chronic lymphocytic leukemia.',
    ],
    [
      'Glioblastoma',
      ['Glioma'],
      'HPA does not hold glioblastoma apart here. Glioma is the nearest, and is broader.',
    ],
    [
      'PDAC',
      ['Pancreatic cancer'],
      'HPA does not say which pancreatic cancers it holds here. Pancreatic cancer is the nearest.',
    ],
    [
      'non\u2013small cell lung cancer',
      ['Lung cancer'],
      'HPA does not split lung cancer by type here. Lung cancer is the nearest, and is broader.',
    ],
    [
      'heart attack',
      ['Acute coronary syndrome'],
      'HPA does not hold heart attacks apart here. Acute coronary syndrome is the nearest, and is broader.',
    ],
    [
      'Myocardial infarction',
      ['Acute coronary syndrome'],
      'HPA does not hold heart attacks apart here. Acute coronary syndrome is the nearest, and is broader.',
    ],
    [
      'brain cancer',
      ['Glioma', 'Meningioma'],
      'HPA names brain tumors by type here, such as Glioma and Meningioma.',
    ],
  ])('is told what HPA holds in its place: %s', (typed, nearest, note) => {
    const miss = missOf(typed);
    expect(miss.nearest).toEqual(nearest);
    expect(miss.message).toContain(` ${note} `);
  });

  it.each([
    'Crohn’s disease',
    'autism spectrum disorder',
    'Desmin-related myopathy',
    'long QT syndrome',
    'hereditary multiple exostoses',
    'thyroid carcinoma',
    'sickle cell anemia',
  ])('is not offered one that shares a general word with it: %s', (typed) => {
    const { message, nearest } = missOf(typed);
    expect(nearest).toEqual([]);
    expect(message).not.toContain('Did you mean');
  });
});
