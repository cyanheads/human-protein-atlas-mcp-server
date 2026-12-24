/**
 * @fileoverview Tests for the search text each filter sends, on all names of the
 * bundled snapshot. The texts are written out in HPA's own syntax.
 * @module tests/services/vocabulary/query-clauses.test
 */

import { describe, expect, it } from 'vitest';
import {
  buildClauses,
  describeMultiplexRelease,
  resolvePlace,
} from '@/services/vocabulary/query-clauses.js';
import type { ClassSource } from '@/services/vocabulary/sources.js';
import {
  CLASS_LEVELS,
  type ClassLevel,
  SECRETED_TO,
  type SearchFilters,
  type Snapshot,
} from '@/services/vocabulary/types.js';
import { BUNDLED_SNAPSHOT as snapshot } from '../../helpers/bundled-snapshot.js';

const textsOf = (filters: SearchFilters) => buildClauses(snapshot, filters).map(({ text }) => text);

const elevatedIn = (source: ClassSource, name: string, level: ClassLevel = 'any') => {
  const [clause] = buildClauses(snapshot, { elevatedIn: [{ source, name, level }] });
  if (!clause) throw new Error('A clause was expected.');
  return clause;
};

/** An error with its reason and the rest of its data. */
const refusal = (reason: string, message: string, data: object = {}) =>
  expect.objectContaining({ message, data: expect.objectContaining({ reason, ...data }) });

describe('elevated_in', () => {
  it.each([
    ['tissue_rna', 'liver', 'tissue_category_rna:Liver', 'Tissue'],
    ['cell_type_rna', 'hepatocytes', 'cell_type_category_rna:Hepatocytes', 'Cell type'],
    ['cell_type_group_rna', 'hepatocytes', 'cell_type_group_category_rna:Hepatocytes', 'Cell type'],
    ['brain_region_rna', 'pons', 'brain_category_rna:Pons', 'Region'],
    ['brain_cell_type_rna', 'Astrocytes', 'sc_brain_region_category_rna:Astrocytes', 'Cell type'],
    ['immune_cell_rna', 'NK cells', 'immune_cell_category_rna:NK-cell', 'Immune cell'],
    ['immune_lineage_rna', 'T cells', 'immune_cell_lineage_category_rna:T-cells', 'Lineage'],
    ['cell_line_rna', 'leukemia', 'celline_category_rna:Leukemia', 'Cancer'],
    ['tissue_protein_ms', 'liver', 'tissue_category_ms:Liver', 'Tissue'],
    ['cell_type_protein_ms', 'hepatocytes', 'dvp_category:Hepatocytes', 'Cell type'],
    ['cancer_rna', 'melanoma', 'cancer_category_rna:Skin Cutaneous Melanoma', 'Cancer'],
  ] as const)('asks %s for each level of %s', (source, name, start, prefix) => {
    const categories: Record<ClassLevel, string> = {
      any: `${prefix} enriched,Group enriched,${prefix} enhanced`,
      enriched: `${prefix} enriched`,
      group_enriched: 'Group enriched',
      enhanced: `${prefix} enhanced`,
      highest: 'Is highest expressed',
    };
    for (const level of CLASS_LEVELS) {
      expect(elevatedIn(source, name, level).text).toBe(`${start};${categories[level]}`);
    }
  });

  it('asks for the group of a tissue, says so, and shows the value of the tissue', () => {
    expect(elevatedIn('tissue_rna', 'Colon')).toEqual({
      filter: 'elevated_in',
      text: 'tissue_category_rna:Intestine;Tissue enriched,Group enriched,Tissue enhanced',
      applied: 'elevated_in "Intestine" (tissue_rna, any level)',
      notice: 'HPA classes colon under Intestine, with duodenum, rectum, and small intestine.',
      place: {
        source: 'tissue_rna',
        name: 'colon',
        columns: [{ column: 't_RNA_colon', header: 'Tissue RNA - colon [nTPM]', name: 'colon' }],
      },
    });
  });

  it('shows the values of all members for a group that was named itself', () => {
    const { applied, notice, place } = elevatedIn('tissue_rna', 'intestine', 'group_enriched');
    expect(applied).toBe('elevated_in "Intestine" (tissue_rna, group enriched)');
    expect(notice).toBeUndefined();
    expect(place?.columns.map(({ name }) => name)).toEqual([
      'colon',
      'duodenum',
      'rectum',
      'small intestine',
    ]);
  });

  it('asks another field for a brain cell type that only the classes among neurons have', () => {
    expect(elevatedIn('brain_cell_type_rna', 'dopaminergic', 'enriched').text).toBe(
      'sc_brain_region_neuron_category_rna:Dopaminergic;Cell type enriched',
    );
    expect(
      elevatedIn('brain_cell_type_rna', 'midbrain-hindbrain inhibitory neurons', 'highest').text,
    ).toBe(
      'sc_brain_region_neuron_category_rna:Midbrain\u2013hindbrain inhibitory neurons;Is highest expressed',
    );
    // The group of such types is a class among all brain cells.
    expect(elevatedIn('brain_cell_type_rna', 'excitatory', 'enriched').text).toBe(
      'sc_brain_region_category_rna:Excitatory;Cell type enriched',
    );
  });

  it('asks for the cancer of a cell line, and counts the other lines', () => {
    const { notice, place, text } = elevatedIn('cell_line_rna', 'HepG2', 'enriched');
    expect(text).toBe('celline_category_rna:Liver cancer;Cancer enriched');
    expect(place).toMatchObject({ name: 'Hep-G2', columns: [{ group: 'Liver cancer' }] });
    expect(notice).toBe('HPA classes Hep-G2 under Liver cancer, with 23 other cell lines.');
  });

  it('names no company for a cell line that is alone in its group', () => {
    expect(elevatedIn('cell_line_rna', 'HCC1576').notice).toBe(
      'HPA classes HCC1576 under Adrenocortical cancer.',
    );
  });

  it('puts all labels of a cancer in one clause', () => {
    expect(elevatedIn('cancer_rna', 'renal cancer', 'enriched')).toEqual({
      filter: 'elevated_in',
      text: 'cancer_category_rna:Kidney Chromophobe,Kidney Renal Clear Cell Carcinoma,Kidney Renal Papillary Cell Carcinoma;Cancer enriched',
      applied:
        'elevated_in "Kidney Chromophobe", "Kidney Renal Clear Cell Carcinoma", "Kidney Renal Papillary Cell Carcinoma" (cancer_rna, enriched)',
    });
    expect(elevatedIn('cancer_rna', 'KIRC', 'enriched').text).toBe(
      'cancer_category_rna:Kidney Renal Clear Cell Carcinoma;Cancer enriched',
    );
  });

  it('refuses a cancer without RNA classes, and lists the 17 that have them', () => {
    expect(() => elevatedIn('cancer_rna', 'carcinoid')).toThrow(
      refusal(
        'cancer_not_covered',
        'HPA has no RNA classes for carcinoid. It has them for breast cancer, cervical cancer, colorectal cancer, endometrial cancer, glioma, head and neck cancer, liver cancer, lung cancer, melanoma, ovarian cancer, pancreatic cancer, prostate cancer, renal cancer, stomach cancer, testis cancer, thyroid cancer, and urothelial cancer.',
        { field: 'elevated_in', value: 'carcinoid' },
      ),
    );
  });

  it('leads from beta cells to the islet type and to multiplex staining', () => {
    expect(() => elevatedIn('cell_type_rna', 'beta cells')).toThrow(
      refusal(
        'unknown_name',
        '"beta cells" is not one of the 155 single-cell types. Pancreatic islet cells is the nearest and pools alpha, beta, and delta cells. For beta cells alone, pass stained_cell_type { tissue: "Pancreas", cell_type: "Beta cells" }. hpa_list_reference lists the accepted names under topic cell_types.',
        { field: 'elevated_in', value: 'beta cells', nearest: ['Pancreatic islet cells'] },
      ),
    );
  });

  it('says which other source has the name', () => {
    expect(() => elevatedIn('tissue_rna', 'hepatocytes')).toThrow(
      'cell_type_rna has "Hepatocytes", cell_type_protein_ms has "Hepatocytes", and cell_type_group_rna has "Hepatocytes".',
    );
  });
});

describe('protein_class', () => {
  it('is one clause for each class', () => {
    expect(
      buildClauses(snapshot, { proteinClasses: ['membrane proteins', 'Transporters'] }),
    ).toEqual([
      {
        filter: 'protein_class',
        text: 'protein_class:Predicted membrane proteins',
        applied: 'protein_class "Predicted membrane proteins"',
      },
      {
        filter: 'protein_class',
        text: 'protein_class:Transporters',
        applied: 'protein_class "Transporters"',
      },
    ]);
  });

  it('refuses a keyword, and says how to pass it', () => {
    expect(() => buildClauses(snapshot, { proteinClasses: ['kinase'] })).toThrow(
      'It is a keyword: pass keyword { type: "molecular_function", value: "kinase" }.',
    );
  });
});

describe('keyword', () => {
  it.each([
    ['disease', 'Diabetes mellitus', 'uniprot_keyword:Disease;Diabetes mellitus', 'disease'],
    ['disease', 'Alzheimer\u2019s disease', 'uniprot_keyword:Disease;Alzheimer disease', 'disease'],
    [
      'biological_process',
      'ion transport',
      'uniprot_keyword:Biological process;Ion transport',
      'biological process',
    ],
    [
      'molecular_function',
      'kinase',
      'uniprot_keyword:Molecular function;Kinase',
      'molecular function',
    ],
  ] as const)('of type %s, %s, is %s', (type, value, text, kind) => {
    const [clause] = buildClauses(snapshot, { keyword: { type, value } });
    expect(clause).toEqual({
      filter: 'keyword',
      text,
      applied: `keyword "${text.slice(text.indexOf(';') + 1)}" (${kind})`,
    });
  });

  it('refuses one of another type, or a protein class, and says what it is', () => {
    expect(() =>
      buildClauses(snapshot, { keyword: { type: 'disease', value: 'Ion transport' } }),
    ).toThrow('It is a keyword of type biological_process.');
    expect(() =>
      buildClauses(snapshot, { keyword: { type: 'molecular_function', value: 'transporters' } }),
    ).toThrow('protein_class has "Transporters".');
  });
});

describe('location', () => {
  it('is any role of the place, or its main one', () => {
    expect(
      buildClauses(snapshot, { location: { name: 'plasma membrane', mainOnly: false } }),
    ).toEqual([
      {
        filter: 'location',
        text: 'subcell_location:Plasma membrane',
        applied: 'location "Plasma membrane"',
      },
    ]);
    expect(buildClauses(snapshot, { location: { name: 'ER', mainOnly: true } })).toEqual([
      {
        filter: 'location',
        text: 'subcell_location:Endoplasmic reticulum;Main location',
        applied: 'location "Endoplasmic reticulum" (main location)',
      },
    ]);
  });

  it('refuses a place HPA divides, with its parts', () => {
    expect(() =>
      buildClauses(snapshot, { location: { name: 'nucleus', mainOnly: false } }),
    ).toThrow(
      '"nucleus" is not one of the 49 places in the cell. HPA names the parts of the nucleus separately: Nucleoplasm, Nuclear speckles, Nuclear bodies, Nucleoli, Nuclear membrane.',
    );
  });
});

describe('secreted_to', () => {
  const LABELS = {
    blood: 'Secreted to blood',
    brain: 'Secreted in brain',
    digestive_system: 'Secreted to digestive system',
    extracellular_matrix: 'Secreted to extracellular matrix',
    female_reproductive_system: 'Secreted in female reproductive system',
    male_reproductive_system: 'Secreted in male reproductive system',
    other_tissues: 'Secreted in other tissues',
    unknown_location: 'Secreted - unknown location',
    intracellular_and_membrane: 'Intracellular and membrane',
    immunoglobulin_genes: 'Immunoglobulin genes',
  };

  it.each(SECRETED_TO)('%s is the label HPA lists', (secretedTo) => {
    expect(buildClauses(snapshot, { secretedTo })).toEqual([
      {
        filter: 'secreted_to',
        text: `sa_location:${LABELS[secretedTo]}`,
        applied: `secreted_to "${LABELS[secretedTo]}"`,
      },
    ]);
    expect(snapshot.fields.get('sa_location')?.slots[0]?.values).toContain(LABELS[secretedTo]);
  });
});

describe('stained_cell_type', () => {
  const stained = (tissue: string, cellType: string, from: Snapshot = snapshot) =>
    buildClauses(from, { stainedCellType: { tissue, cellType } });

  it('names the panel, the tissue, and the cell type', () => {
    expect(stained('pancreas', 'beta cell')).toEqual([
      {
        filter: 'stained_cell_type',
        text: 'multiplex_tissue:Pancreas;Pancreas;Beta cells',
        applied: 'stained_cell_type "Beta cells" in "Pancreas"',
      },
    ]);
    // The panel is named after the cells, not the tissue.
    expect(stained('bronchus', 'cilia axoneme')[0]?.text).toBe(
      'multiplex_tissue:Ciliated cells;Bronchus;Cilia axoneme',
    );
  });

  it('asks both panels of a tissue that separate the cell type', () => {
    expect(stained('Testis', 'spermatocytes 1')[0]?.text).toBe(
      'multiplex_tissue:Spermatocytes,Spermatogonia;Testis;Spermatocytes 1',
    );
    expect(stained('Testis', 'Spermatocytes 2')[0]?.text).toBe(
      'multiplex_tissue:Spermatocytes;Testis;Spermatocytes 2',
    );
  });

  it('refuses a cell type the tissue has no panel for, and says which has', () => {
    expect(() => stained('kidney', 'beta cells')).toThrow(
      '"beta cells" is not one of the 5 cell types that multiplex staining separates in Kidney. Pancreas has "Beta cells".',
    );
    expect(() => stained('pancreas', 'podocyte')).toThrow('Kidney has "Podocytes".');
  });

  it('refuses a tissue without multiplex staining', () => {
    expect(() => stained('liver', 'hepatocytes')).toThrow(
      refusal(
        'unknown_name',
        '"liver" is not one of the 9 tissues with multiplex staining. hpa_list_reference lists the accepted names under topic multiplex.',
        { field: 'stained_cell_type', topic: 'multiplex' },
      ),
    );
  });

  it('warns that names can be out of date once HPA serves a newer release', () => {
    const NOTE =
      'Multiplex names are from release 26.0 and HPA now serves 27.0, so this one may have changed.';
    const newer = { ...snapshot, release: { version: '27.0', date: '2027-11-01' } };
    expect(describeMultiplexRelease(newer)).toBe(NOTE);
    expect(describeMultiplexRelease(snapshot)).toBeUndefined();
    expect(() => stained('liver', 'hepatocytes', newer)).toThrow(NOTE);
    expect(() => stained('kidney', 'beta cells', newer)).toThrow(
      `Pancreas has "Beta cells". ${NOTE}`,
    );
  });
});

describe('prognostic', () => {
  const prognostic = (
    cancer: string,
    direction: 'any' | 'favorable' | 'unfavorable',
    validatedOnly = false,
  ) => buildClauses(snapshot, { prognostic: { cancer, direction, validatedOnly } });

  it('takes validated and potential results alike, unless told otherwise', () => {
    expect(prognostic('melanoma', 'unfavorable')).toEqual([
      {
        filter: 'prognostic',
        text: 'prognostic:Skin Cutaneous Melanoma;Unfavorable - potential prognostic,Unfavorable - validated prognostic',
        applied: 'prognostic "Skin Cutaneous Melanoma" (unfavorable)',
        survival: {
          cancers: [{ label: 'Skin Cutaneous Melanoma', validated: false }],
          direction: 'unfavorable',
          validatedOnly: false,
        },
      },
    ]);
    expect(prognostic('melanoma', 'any')[0]?.text).toBe(
      'prognostic:Skin Cutaneous Melanoma;Favorable - potential prognostic,Favorable - validated prognostic,Unfavorable - potential prognostic,Unfavorable - validated prognostic',
    );
  });

  it('puts two labels of one cancer in one clause', () => {
    expect(prognostic('lung cancer', 'favorable')[0]?.text).toBe(
      'prognostic:Lung Adenocarcinoma,Lung Squamous Cell Carcinoma;Favorable - potential prognostic,Favorable - validated prognostic',
    );
  });

  it('asks for validated results only where a second cohort exists', () => {
    expect(prognostic('kidney cancer', 'any', true)).toEqual([
      {
        filter: 'prognostic',
        text: 'prognostic:Kidney Renal Clear Cell Carcinoma;Favorable - validated prognostic,Unfavorable - validated prognostic',
        applied: 'prognostic "Kidney Renal Clear Cell Carcinoma" (any direction, validated only)',
        // The two kidney cancers without a second cohort are left out.
        survival: {
          cancers: [{ label: 'Kidney Renal Clear Cell Carcinoma', validated: true }],
          direction: 'any',
          validatedOnly: true,
        },
      },
    ]);
  });

  it('refuses a cancer without a second cohort, or without survival data', () => {
    expect(() => prognostic('melanoma', 'any', true)).toThrow(
      refusal(
        'cancer_not_covered',
        'HPA has no validation cohorts for melanoma. It has them for breast cancer, colorectal cancer, glioma, liver cancer, lung cancer, ovarian cancer, pancreatic cancer, and renal cancer.',
        { field: 'prognostic' },
      ),
    );
    expect(() => prognostic('skin cancer', 'any')).toThrow(
      'HPA has no survival results for skin cancer.',
    );
    // A label of the protein data alone.
    expect(() => prognostic('PDAC', 'any')).toThrow(
      'HPA has no survival results for Pancreatic ductal adenocarcinoma.',
    );
  });

  it('refuses a name that is no cancer', () => {
    expect(() => prognostic('liver', 'any')).toThrow(
      refusal(
        'unknown_name',
        expect.stringContaining('"liver" is not one of the 20 cancers HPA holds'),
        { field: 'prognostic', topic: 'cancers' },
      ),
    );
  });
});

describe('tumor_protein', () => {
  const tumorProtein = (cancer: string, direction: 'any' | 'down' | 'up') =>
    buildClauses(snapshot, { tumorProtein: { cancer, direction } });

  it('asks for the direction, or for both', () => {
    expect(tumorProtein('pancreatic cancer', 'up')).toEqual([
      {
        filter: 'tumor_protein',
        text: 'cancer_de_ms_cptac:Pancreatic ductal adenocarcinoma;Upregulated',
        applied: 'tumor_protein "Pancreatic ductal adenocarcinoma" (up)',
        tumorProtein: {
          cancers: [{ label: 'Pancreatic ductal adenocarcinoma', file: 'Pancreatic DAC' }],
          direction: 'up',
        },
      },
    ]);
    expect(tumorProtein('endometrial cancer', 'any')).toEqual([
      {
        filter: 'tumor_protein',
        text: 'cancer_de_ms_cptac:Uterine Corpus Endometrial Carcinoma,Endometrioid adenocarcinoma;Upregulated,Downregulated',
        applied:
          'tumor_protein "Uterine Corpus Endometrial Carcinoma", "Endometrioid adenocarcinoma" (up or down)',
        tumorProtein: {
          cancers: [
            { label: 'Uterine Corpus Endometrial Carcinoma', file: 'Uterine CEC' },
            { label: 'Endometrioid adenocarcinoma', file: 'Endometrioid AC' },
          ],
          direction: 'any',
        },
      },
    ]);
    expect(tumorProtein('Lung SQCC', 'down')[0]?.text).toBe(
      'cancer_de_ms_cptac:Lung Squamous Cell Carcinoma;Downregulated',
    );
  });

  it('refuses a cancer CPTAC did not measure', () => {
    expect(() => tumorProtein('melanoma', 'any')).toThrow(
      refusal(
        'cancer_not_covered',
        'HPA has no comparisons of tumor and normal protein for melanoma. It has them for colorectal cancer, endometrial cancer, glioma, head and neck cancer, liver cancer, lung cancer, ovarian cancer, pancreatic cancer, and renal cancer.',
        { field: 'tumor_protein', value: 'melanoma' },
      ),
    );
  });
});

describe('several filters', () => {
  it('are one clause each, in a fixed order', () => {
    expect(
      textsOf({
        advancedQuery: 'chromosome:7 NOT protein_class:Enzymes',
        geneIds: ['ENSG00000163631', 'ENSG00000141510'],
        tumorProtein: { cancer: 'glioma', direction: 'up' },
        prognostic: { cancer: 'glioma', direction: 'favorable', validatedOnly: true },
        stainedCellType: { tissue: 'Kidney', cellType: 'Podocytes' },
        secretedTo: 'blood',
        location: { name: 'Cytosol', mainOnly: false },
        keyword: { type: 'disease', value: 'Epilepsy' },
        proteinClasses: ['Transporters'],
        elevatedIn: [
          { source: 'tissue_rna', name: 'liver', level: 'enriched' },
          { source: 'cell_type_rna', name: 'Hepatocytes', level: 'highest' },
        ],
      }),
    ).toEqual([
      'tissue_category_rna:Liver;Tissue enriched',
      'cell_type_category_rna:Hepatocytes;Is highest expressed',
      'protein_class:Transporters',
      'uniprot_keyword:Disease;Epilepsy',
      'subcell_location:Cytosol',
      'sa_location:Secreted to blood',
      'multiplex_tissue:Kidney;Kidney;Podocytes',
      'prognostic:Glioblastoma Multiforme;Favorable - validated prognostic',
      'cancer_de_ms_cptac:Glioblastoma multiforme;Upregulated',
      'external_id:ENSG00000163631,ENSG00000141510',
      'chromosome:7',
      'NOT protein_class:Enzymes',
    ]);
  });

  it('are none when nothing is given', () => {
    expect(buildClauses(snapshot, {})).toEqual([]);
    expect(buildClauses(snapshot, { elevatedIn: [], proteinClasses: [] })).toEqual([]);
  });

  it('count the genes of a list', () => {
    expect(buildClauses(snapshot, { geneIds: ['ENSG00000163631'] })).toEqual([
      {
        filter: 'genes',
        text: 'external_id:ENSG00000163631',
        applied: 'genes (1 listed)',
      },
    ]);
  });
});

describe('every name a class filter accepts', () => {
  it('is sent as a value its field lists', () => {
    const wrong = Object.entries(snapshot.names.classes).flatMap(([source, names]) =>
      names.entries.flatMap(({ value }) => {
        const { text } = elevatedIn(source as ClassSource, value, 'enriched');
        const [, field = '', sent = ''] = /^([a-z_]+):(.+);[^;]+$/.exec(text) ?? [];
        return snapshot.fields.get(field)?.slots[0]?.values?.includes(sent) ? [] : text;
      }),
    );
    expect(wrong).toEqual([]);
  });
});

describe('the place of a value limit', () => {
  it('is a name of the source, by any of its forms', () => {
    expect(resolvePlace(snapshot, 'tissue_rna', 'Heart')).toEqual({
      source: 'tissue_rna',
      name: 'heart muscle',
      columns: [
        {
          column: 't_RNA_heart_muscle',
          header: 'Tissue RNA - heart muscle [nTPM]',
          name: 'heart muscle',
        },
      ],
    });
    expect(resolvePlace(snapshot, 'tissue_protein_ihc', 'skin 2')).toMatchObject({
      name: 'skin',
      columns: [{ column: 't_APE_skin' }],
    });
  });

  it('is the group of tissues where only the group has the name', () => {
    expect(resolvePlace(snapshot, 'tissue_protein_ms', 'lymphoid tissue')).toMatchObject({
      name: 'Lymphoid tissue',
      columns: [{ name: 'lymph node' }, { name: 'spleen' }],
    });
  });

  it('is an error that says which source has the name', () => {
    expect(() => resolvePlace(snapshot, 'tissue_protein_ihc', 'hepatocytes')).toThrow(
      refusal(
        'unknown_name',
        '"hepatocytes" is not one of the 59 stained tissues. cell_type_rna has "Hepatocytes" and cell_type_protein_ms has "Hepatocytes". hpa_list_reference lists the accepted names under topic tissues.',
        { field: 'value_limits' },
      ),
    );
  });
});
