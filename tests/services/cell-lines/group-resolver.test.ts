/**
 * @fileoverview Unit tests for resolving HPA cell-line cancer groups and `places.ts`
 * `missClassed` redirection for `cell_line_rna`.
 * @module tests/services/cell-lines/group-resolver.test
 */

import { McpError } from '@cyanheads/mcp-ts-core/errors';
import { describe, expect, it } from 'vitest';
import { resolveCellLineGroup } from '@/services/cell-lines/group-resolver.js';
import { TCGA_STUDIES } from '@/services/cell-lines/tcga-studies.js';
import { CANCERS, LABEL_ALIASES } from '@/services/vocabulary/cancer-crosswalk.js';
import { missClassed } from '@/services/vocabulary/places.js';
import { BUNDLED_SNAPSHOT } from '../../helpers/bundled-snapshot.js';

describe('resolveCellLineGroup', () => {
  it('resolves all 30 HPA cell-line groups to their cell_RNA_* column specifier', () => {
    const groups = new Set(
      BUNDLED_SNAPSHOT.valueColumns.cell_line_rna.flatMap(({ group }) => (group ? [group] : [])),
    );
    expect(groups.size).toBe(30);
    for (const group of groups) {
      const resolved = resolveCellLineGroup(BUNDLED_SNAPSHOT, group);
      expect(resolved.name).toBe(group);
      expect(resolved.column).toMatch(/^cell_RNA_/);
      expect(resolved.columns.length).toBeGreaterThan(0);
    }
  });

  it.each([
    ['pancreatic cancer', 'Pancreatic cancer', 'cell_RNA_pancreatic_cancer'],
    ['Head and Neck cancer', 'Head and neck cancer', 'cell_RNA_head_and_neck_cancer'],
    ['Head and neck cancer', 'Head and neck cancer', 'cell_RNA_head_and_neck_cancer'],
    ['bowel cancer', 'Colorectal cancer', 'cell_RNA_colorectal_cancer'],
    ['CRC', 'Colorectal cancer', 'cell_RNA_colorectal_cancer'],
    ['stomach cancer', 'Gastric cancer', 'cell_RNA_gastric_cancer'],
    ['renal cancer', 'Kidney cancer', 'cell_RNA_kidney_cancer'],
    ['leukaemia', 'Leukemia', 'cell_RNA_leukemia'],
    ['testicular cancer', 'Testis cancer', 'cell_RNA_testis_cancer'],
    ['multiple myeloma', 'Myeloma', 'cell_RNA_myeloma'],
    ['urothelial cancer', 'Bladder cancer', 'cell_RNA_bladder_cancer'],
    ['cholangiocarcinoma', 'Bile duct cancer', 'cell_RNA_bile_duct_cancer'],
    ['oesophageal cancer', 'Esophageal cancer', 'cell_RNA_esophageal_cancer'],
    ['breast carcinoma', 'Breast cancer', 'cell_RNA_breast_cancer'],
    ['non-cancerous', 'Non-cancerous', 'cell_RNA_non-cancerous'],
    ['uncategorized', 'Uncategorized', 'cell_RNA_uncategorized'],
  ])(
    'resolves %s -> %s (%s) with no broader-group notice',
    (input, expectedName, expectedColumn) => {
      const resolved = resolveCellLineGroup(BUNDLED_SNAPSHOT, input);
      expect(resolved.name).toBe(expectedName);
      expect(resolved.column).toBe(expectedColumn);
      expect(resolved.notice).toBeUndefined();
      expect(resolved.defaultCompareTo).toBeUndefined();
    },
  );

  it.each([
    ['melanoma', 'Skin cancer', 'SKCM'],
    ['SKCM', 'Skin cancer', 'SKCM'],
    ['glioma', 'Brain cancer', undefined],
    ['glioblastoma', 'Brain cancer', 'GBM'],
    ['GBM', 'Brain cancer', 'GBM'],
    ['LGG', 'Brain cancer', 'LGG'],
    ['lower grade glioma', 'Brain cancer', 'LGG'],
    ['endometrial cancer', 'Uterine cancer', 'UCEC'],
    ['UCEC', 'Uterine cancer', 'UCEC'],
    ['colon cancer', 'Colorectal cancer', 'COAD'],
    ['COAD', 'Colorectal cancer', 'COAD'],
    ['rectal cancer', 'Colorectal cancer', 'READ'],
    ['READ', 'Colorectal cancer', 'READ'],
    ['hepatocellular carcinoma', 'Liver cancer', 'LIHC'],
    ['HCC', 'Liver cancer', 'LIHC'],
    ['LIHC', 'Liver cancer', 'LIHC'],
    ['PDAC', 'Pancreatic cancer', 'PAAD'],
    ['PAAD', 'Pancreatic cancer', 'PAAD'],
    ['LUAD', 'Lung cancer', 'LUAD'],
    ['LUSC', 'Lung cancer', 'LUSC'],
    ['RCC', 'Kidney cancer', undefined],
    ['ccRCC', 'Kidney cancer', 'KIRC'],
    ['KIRC', 'Kidney cancer', 'KIRC'],
    ['KIRP', 'Kidney cancer', 'KIRP'],
    ['KICH', 'Kidney cancer', 'KICH'],
    ['LAML', 'Leukemia', 'LAML'],
    ['AML', 'Leukemia', 'LAML'],
    ['NSCLC', 'Lung cancer', undefined],
    ['SCLC', 'Lung cancer', undefined],
    ['mesothelioma', 'Lung cancer', undefined],
    ['osteosarcoma', 'Bone cancer', undefined],
    ['Ewing sarcoma', 'Bone cancer', undefined],
    ["Ewing's sarcoma", 'Bone cancer', undefined],
    ['CML', 'Leukemia', undefined],
    ['ALL', 'Leukemia', undefined],
    ['CLL', 'Leukemia', undefined],
    ['DLBCL', 'Lymphoma', undefined],
    ['TNBC', 'Breast cancer', undefined],
  ] as const)(
    'maps narrower name %s -> %s (defaultCompareTo: %s) with a broader-group notice',
    (input, expectedGroup, expectedCode) => {
      const resolved = resolveCellLineGroup(BUNDLED_SNAPSHOT, input);
      expect(resolved.name).toBe(expectedGroup);
      expect(resolved.defaultCompareTo).toBe(expectedCode);
      expect(resolved.notice).toContain(expectedGroup);
      expect(resolved.notice).toContain('disease_subtype');
    },
  );

  it('resolves every TCGA_STUDIES entry and every non-carcinoid cancer-crosswalk entry', () => {
    for (const study of TCGA_STUDIES) {
      for (const term of [study.code, study.name, ...(study.aliases ?? [])]) {
        const resolved = resolveCellLineGroup(BUNDLED_SNAPSHOT, term);
        expect(resolved.name).toBeTruthy();
      }
    }
    for (const entry of CANCERS) {
      if (entry.plain === 'carcinoid') continue;
      for (const term of [
        entry.plain,
        ...(entry.aliases ?? []),
        ...entry.tcga.map(({ label }) => label),
        ...entry.cptac.flatMap(({ label, file }) => [label, file]),
      ]) {
        const resolved = resolveCellLineGroup(BUNDLED_SNAPSHOT, term);
        expect(resolved.name).toBeTruthy();
      }
    }
    for (const [label, aliases] of LABEL_ALIASES) {
      for (const term of [label, ...aliases]) {
        const resolved = resolveCellLineGroup(BUNDLED_SNAPSHOT, term);
        expect(resolved.name).toBeTruthy();
      }
    }
  });

  it('refuses carcinoid and unrelated cancers without misleading suggestions via keepCouldMean', () => {
    for (const bad of ['carcinoid', 'spleen cancer', 'chondrosarcoma', 'myelofibrosis']) {
      let caught: unknown;
      try {
        resolveCellLineGroup(BUNDLED_SNAPSHOT, bad);
      } catch (error) {
        caught = error;
      }
      expect(caught, bad).toBeInstanceOf(McpError);
      const err = caught as McpError;
      expect(err.data, bad).toMatchObject({
        reason: 'unknown_name',
        field: 'cancer',
        value: bad,
        topic: 'cell_lines',
        nearest: [],
      });
      expect(err.message, bad).not.toContain('Did you mean');
    }
  });

  it('throws unknown_name with topic cell_lines and nearest groups for unknown cancer', () => {
    let caught: unknown;
    try {
      resolveCellLineGroup(BUNDLED_SNAPSHOT, 'pancreatic cancr');
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(McpError);
    const err = caught as McpError;
    expect(err.data).toMatchObject({
      reason: 'unknown_name',
      field: 'cancer',
      value: 'pancreatic cancr',
      topic: 'cell_lines',
    });
    expect(err.data?.nearest).toContain('Pancreatic cancer');
  });

  it('guides callers who pass an individual cell line name to its cancer group', () => {
    let caught: unknown;
    try {
      resolveCellLineGroup(BUNDLED_SNAPSHOT, 'Capan-1');
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(McpError);
    const err = caught as McpError;
    expect(err.data).toMatchObject({ reason: 'unknown_name', topic: 'cell_lines' });
    expect(err.message).toContain('"Capan-1" is a single cell line in Pancreatic cancer');
    expect(err.message).toContain('hpa_get_expression');
  });
});

describe('missClassed for cell_line_rna', () => {
  it('points large cell-line groups to hpa_find_cell_lines', () => {
    const miss = missClassed(BUNDLED_SNAPSHOT, 'Leukemia');
    expect(miss).toEqual({
      kind: 'miss',
      value: 'Leukemia',
      topic: 'cell_lines',
      nearest: [],
      note: 'HPA gives it classes in cell_line_rna, without values. Use hpa_find_cell_lines with cancer "Leukemia" to read all 93 lines, or pass some of them here: hpa_list_reference with topic cell_lines and filter Leukemia lists them.',
    });
  });

  it('keeps small cell-line groups naming their members directly', () => {
    const miss = missClassed(BUNDLED_SNAPSHOT, 'Gallbladder cancer');
    expect(miss).toEqual({
      kind: 'miss',
      value: 'Gallbladder cancer',
      topic: 'cell_lines',
      nearest: ['SNU-308'],
      note: 'HPA gives it classes in cell_line_rna, without values. To read values, pass its members: SNU-308.',
    });
  });
});
