/**
 * @fileoverview Tests for the tables written by hand: the columns of each source, the
 * groups HPA classes tissues under, and the cancers with each dataset's labels. Every
 * row is checked against the bundled snapshot of release 26.0.
 * @module tests/services/vocabulary/tables.test
 */

import { describe, expect, it } from 'vitest';
import { listCancers, listTumorTypes, resolveCancer } from '@/services/vocabulary/cancers.js';
import { CLASS_GROUPS } from '@/services/vocabulary/class-groups.js';
import { buildClauses, resolvePlace } from '@/services/vocabulary/query-clauses.js';
import { CLASS_SOURCES, classColumnsOf, TAU_COLUMN } from '@/services/vocabulary/sources.js';
import type { CancerLabels } from '@/services/vocabulary/types.js';
import { BUNDLED_SNAPSHOT as snapshot } from '../../helpers/bundled-snapshot.js';

/** The one header behind a column specifier. */
const headerOf = (column: string | undefined) => {
  const headers = snapshot.columns.get(column ?? '') ?? [];
  expect(headers).toHaveLength(1);
  return headers[0];
};

const listed = (field: string, slot = 0) => snapshot.fields.get(field)?.slots[slot]?.values ?? [];

describe('the class columns of a source', () => {
  it.each([
    ['tissue_rna', 'rnats', 'rnatd', 'rnatss', 'rnatsm', 'RNA tissue', 'nTPM'],
    ['cell_type_rna', 'rnascs', 'rnascd', 'rnascss', 'rnascsm', 'RNA single cell type', 'nCPM'],
    ['brain_region_rna', 'rnabrs', 'rnabrd', 'rnabrss', 'rnabrsm', 'RNA brain regional', 'nTPM'],
    [
      'brain_cell_type_rna',
      'rnasnbs',
      'rnasnbd',
      'rnasnbss',
      'rnasnbsm',
      'RNA single nuclei brain',
      'nCPM',
    ],
    ['immune_cell_rna', 'rnabcs', 'rnabcd', 'rnabcss', 'rnabcsm', 'RNA blood cell', 'nTPM'],
    ['cell_line_rna', 'rnacls', 'rnacld', 'rnaclss', 'rnaclsm', 'RNA cell line', 'nTPM'],
    ['tissue_protein_ms', 'prts', 'prtd', 'prtss', 'prtsm', 'Protein tissue', 'Intensity'],
    [
      'cell_type_protein_ms',
      'prcts',
      'prctd',
      'prctss',
      'prctsm',
      'Protein cell type',
      'Intensity',
    ],
    [
      'cell_type_group_rna',
      'rnascgs',
      'rnascgd',
      'rnascgss',
      'rnascgsm',
      'RNA single cell type group',
      'nCPM',
    ],
    ['immune_lineage_rna', 'rnabls', 'rnabld', 'rnablss', 'rnablsm', 'RNA blood lineage', 'nTPM'],
    ['cancer_rna', 'rnacas', 'rnacad', 'rnacass', 'rnacasm', 'RNA cancer', 'pTPM'],
  ] as const)('are for %s %s, %s, %s, and %s', (source, ...columns) => {
    const [name, distribution, score, elevated, of, unit] = columns;
    expect(classColumnsOf(source)).toEqual({ class: name, distribution, score, elevated });
    expect([name, distribution, score, elevated].map(headerOf)).toEqual([
      `${of} specificity`,
      `${of} distribution`,
      `${of} specificity score`,
      `${of} specific ${unit}`,
    ]);
  });

  it('are others among neurons, which only the brain cell types have', () => {
    const columns = classColumnsOf('brain_cell_type_rna', true);
    expect(columns).toEqual({
      class: 'rnasnbns',
      distribution: 'rnasnbnd',
      score: 'rnasnbnss',
      elevated: 'rnasnbnsm',
    });
    expect(Object.values(columns).map(headerOf)).toEqual([
      'RNA single nuclei brain neurons specificity',
      'RNA single nuclei brain neurons distribution',
      'RNA single nuclei brain neurons specificity score',
      'RNA single nuclei brain neurons specific nCPM',
    ]);
    for (const source of CLASS_SOURCES) {
      if (source === 'brain_cell_type_rna') continue;
      expect(classColumnsOf(source, true)).toEqual(classColumnsOf(source));
    }
  });

  it('stand beside a tau score, where HPA has one', () => {
    expect(
      Object.fromEntries(
        Object.entries(TAU_COLUMN).map(([key, column]) => [key, headerOf(column)]),
      ),
    ).toEqual({
      tissue_rna: 'TAU score - Tissue',
      cell_type_rna: 'TAU score - Single Cell Type',
      brain_region_rna: 'TAU score - Brain',
      brain_cell_type_rna: 'TAU score - Single nuclei brain',
      immune_cell_rna: 'TAU score - Blood',
      tissue_protein_ms: 'TAU score - Tissue protein MS',
      cell_type_protein_ms: 'TAU score - Cell type protein',
    });
  });
});

describe('the names of a source', () => {
  it.each([
    ['tissue_rna', 51],
    ['tissue_rna_hpa', 40],
    ['tissue_rna_gtex', 28],
    ['tissue_rna_fantom', 46],
    ['cell_type_rna', 155],
    ['brain_region_rna', 11],
    ['brain_cell_type_rna', 48],
    ['immune_cell_rna', 19],
    ['cell_line_rna', 1206],
    ['tissue_protein_ms', 20],
    ['cell_type_protein_ms', 27],
    ['tissue_protein_ihc', 59],
  ] as const)('of %s are %i', (source, count) => {
    expect(snapshot.names.values[source].entries).toHaveLength(count);
  });

  it('come from one column each, but for staining with its cell types', () => {
    expect(snapshot.valueColumns.tissue_protein_ihc).toHaveLength(281);
    expect(snapshot.valueColumns.cell_line_rna).toHaveLength(1206);
    expect(snapshot.names.classes.cell_type_group_rna.entries).toHaveLength(54);
    expect(snapshot.names.classes.immune_lineage_rna.entries).toHaveLength(6);
    expect(snapshot.names.classes.cancer_rna.entries).toHaveLength(21);
  });
});

/** The search field that has the classes of a source with groups of tissues or cells. */
const CLASS_FIELD = {
  tissue_rna: 'tissue_category_rna',
  tissue_protein_ms: 'tissue_category_ms',
  cell_type_protein_ms: 'dvp_category',
} as const;

/** Each group with the names inside it. */
const GROUPS: readonly {
  readonly group: string;
  readonly members: readonly string[];
  readonly source: keyof typeof CLASS_FIELD;
}[] = [
  {
    source: 'tissue_rna',
    group: 'Intestine',
    members: ['colon', 'duodenum', 'rectum', 'small intestine'],
  },
  {
    source: 'tissue_rna',
    group: 'Lymphoid tissue',
    members: ['appendix', 'lymph node', 'spleen', 'thymus', 'tonsil'],
  },
  {
    source: 'tissue_rna',
    group: 'Brain',
    members: [
      'amygdala',
      'basal ganglia',
      'cerebellum',
      'cerebral cortex',
      'hippocampal formation',
      'hypothalamus',
      'midbrain',
      'spinal cord',
    ],
  },
  {
    source: 'tissue_protein_ms',
    group: 'Intestine',
    members: ['colon', 'duodenum', 'ileum', 'jejunum'],
  },
  {
    source: 'tissue_protein_ms',
    group: 'Lymphoid tissue',
    members: ['lymph node', 'spleen'],
  },
  {
    source: 'cell_type_protein_ms',
    group: 'Alveolar cell types',
    members: ['Alveolar cells type 1', 'Alveolar cells type 2'],
  },
  {
    source: 'cell_type_protein_ms',
    group: 'T-cells',
    members: ['CD4 T-cells', 'CD8 T-cells'],
  },
  {
    source: 'cell_type_protein_ms',
    group: 'Fallopian tube cells',
    members: ['Ciliated cells', 'Secretory cells'],
  },
];

describe('the groups HPA classes names under', () => {
  it.each(GROUPS)('hold in $source for $group', ({ group, members, source }) => {
    expect(CLASS_GROUPS[source]?.find((entry) => entry.group === group)?.members).toEqual(members);
    const classes = listed(CLASS_FIELD[source]);
    expect(classes).toContain(group);

    const valueNames = snapshot.valueColumns[source].map(({ name }) => name);
    for (const member of members) {
      expect(valueNames).toContain(member);
      // HPA lists no class for the member itself, so its group is searched.
      expect(classes).not.toContain(member);
      const [clause] = buildClauses(snapshot, {
        elevatedIn: [{ source, name: member, level: 'enriched' }],
      });
      expect(clause?.text).toMatch(new RegExp(`^${CLASS_FIELD[source]}:${group};\\w`));
      expect(clause?.place).toMatchObject({ source, name: member, columns: [{ name: member }] });
    }
  });

  it.each(GROUPS)('are accepted by name in $source: $group', ({ group, members, source }) => {
    const [clause] = buildClauses(snapshot, {
      elevatedIn: [{ source, name: group.toUpperCase(), level: 'any' }],
    });
    expect(clause?.notice).toBeUndefined();
    expect(clause?.place?.name).toBe(group);
    expect(clause?.place?.columns.map(({ name }) => name).sort()).toEqual([...members].sort());
    const place = resolvePlace(snapshot, source, group.toLowerCase());
    expect(place.columns.map(({ name }) => name).sort()).toEqual([...members].sort());
  });

  it('are no others in these sources', () => {
    for (const source of ['tissue_rna', 'tissue_protein_ms', 'cell_type_protein_ms'] as const) {
      expect(CLASS_GROUPS[source]?.map(({ group }) => group)).toEqual(
        GROUPS.flatMap((entry) => (entry.source === source ? entry.group : [])),
      );
    }
  });

  it('hold each neuron type once, all of them types with a value and a class of their own', () => {
    const groups = CLASS_GROUPS.brain_cell_type_rna ?? [];
    expect(groups.map(({ group, members }) => [group, members.length])).toEqual([
      ['Excitatory', 15],
      ['Inhibitory', 10],
      ['Specialized neurotransmitter neurons', 6],
    ]);
    const members = groups.flatMap((entry) => entry.members);
    expect(new Set(members).size).toBe(31);
    const named = snapshot.valueColumns.brain_cell_type_rna.map(({ name }) => name);
    expect(members.filter((name) => !named.includes(name))).toEqual([]);
    const neurons = listed('sc_brain_region_neuron_category_rna');
    expect(members.filter((name) => !neurons.includes(name))).toEqual([]);
  });

  it('leave no name of a source without a class', () => {
    for (const source of CLASS_SOURCES) {
      const names = snapshot.names.values[source as 'tissue_rna']?.entries ?? [];
      const unclassed = names.filter(({ value }) => !snapshot.names.classes[source].find(value));
      expect([source, unclassed]).toEqual([source, []]);
    }
  });
});

/** A TCGA label with a validation cohort beside it. */
const V = (label: string) => ({ label, validated: true });
const T = (label: string) => ({ label, validated: false });

/** Every cancer HPA stained, with its TCGA labels, then its CPTAC labels with the data file's. */
const CANCERS: readonly (readonly [
  plain: string,
  tcga: readonly { label: string; validated: boolean }[],
  cptac: Readonly<Record<string, string>>,
])[] = [
  ['breast cancer', [V('Breast Invasive Carcinoma')], {}],
  ['carcinoid', [], {}],
  ['cervical cancer', [T('Cervical Squamous Cell Carcinoma and Endocervical Adenocarcinoma')], {}],
  [
    'colorectal cancer',
    [V('Colon Adenocarcinoma'), V('Rectum Adenocarcinoma')],
    { 'Colon adenocarcinoma': 'Colon AC' },
  ],
  [
    'endometrial cancer',
    [T('Uterine Corpus Endometrial Carcinoma')],
    {
      'Uterine Corpus Endometrial Carcinoma': 'Uterine CEC',
      'Endometrioid adenocarcinoma': 'Endometrioid AC',
    },
  ],
  ['glioma', [V('Glioblastoma Multiforme')], { 'Glioblastoma multiforme': 'Glioblastoma' }],
  [
    'head and neck cancer',
    [T('Head and Neck Squamous Cell Carcinoma')],
    { 'Head and Neck Squamous Cell Carcinoma': 'Head and Neck SQCC' },
  ],
  [
    'liver cancer',
    [V('Liver Hepatocellular Carcinoma')],
    { 'Liver hepatocellular carcinoma': 'Liver HC' },
  ],
  [
    'lung cancer',
    [V('Lung Adenocarcinoma'), V('Lung Squamous Cell Carcinoma')],
    { 'Lung adenocarcinoma': 'Lung AC', 'Lung Squamous Cell Carcinoma': 'Lung SQCC' },
  ],
  ['lymphoma', [], {}],
  ['melanoma', [T('Skin Cutaneous Melanoma')], {}],
  [
    'ovarian cancer',
    [V('Ovary Serous Cystadenocarcinoma')],
    { 'Ovary Serous Cystadenocarcinoma': 'Ovary SC' },
  ],
  [
    'pancreatic cancer',
    [V('Pancreatic Adenocarcinoma')],
    { 'Pancreatic ductal adenocarcinoma': 'Pancreatic DAC' },
  ],
  ['prostate cancer', [T('Prostate Adenocarcinoma')], {}],
  [
    'renal cancer',
    [
      T('Kidney Chromophobe'),
      V('Kidney Renal Clear Cell Carcinoma'),
      T('Kidney Renal Papillary Cell Carcinoma'),
    ],
    { 'Renal cell carcinoma': 'Renal cell carcinoma' },
  ],
  ['skin cancer', [], {}],
  ['stomach cancer', [T('Stomach Adenocarcinoma')], {}],
  ['testis cancer', [T('Testicular Germ Cell Tumor')], {}],
  ['thyroid cancer', [T('Thyroid Carcinoma')], {}],
  ['urothelial cancer', [T('Bladder Urothelial Carcinoma')], {}],
];

/** The labels of a cancer that has to be known. */
const cancerOf = (name: string): CancerLabels => {
  const cancer = resolveCancer(name);
  if (cancer.kind === 'miss') throw new Error(`"${name}" is no cancer.`);
  return cancer;
};

const labelsOf = (name: string) => {
  const { cptac, name: read, staining, tcga } = cancerOf(name);
  return {
    name: read,
    staining,
    tcga: tcga.map(({ label }) => label),
    cptac: cptac.map(({ label }) => label),
  };
};

describe('the cancers', () => {
  it('are the 20 HPA stained', () => {
    expect(listCancers().map(({ plain }) => plain)).toEqual(CANCERS.map(([plain]) => plain));
  });

  it.each(CANCERS)('%s has its labels in each dataset', (plain, tcga, cptac) => {
    expect(cancerOf(plain)).toEqual({
      kind: 'hit',
      name: plain,
      staining: plain,
      tcga,
      cptac: Object.entries(cptac).map(([label, file]) => ({ label, file })),
    });
  });

  it.each(CANCERS)('%s has labels that release 26.0 lists', (_, tcga, cptac) => {
    for (const { label, validated } of tcga) {
      expect(listed('prognostic')).toContain(label);
      expect(listed('cancer_category_rna')).toContain(label);
      const column = `prognostic_${label.replaceAll(' ', '_')}`;
      expect(snapshot.columns.has(`${column}_(TCGA)`)).toBe(true);
      expect(snapshot.columns.has(`${column}_(validation)`)).toBe(validated);
    }
    for (const label of Object.keys(cptac)) expect(listed('cancer_de_ms_cptac')).toContain(label);
  });

  it('cover every label of the three datasets', () => {
    const tcga = CANCERS.flatMap(([, labels]) => labels.map(({ label }) => label)).sort();
    const cptac = CANCERS.flatMap(([, , labels]) => Object.keys(labels)).sort();
    const named = (field: string) => listed(field).filter((name) => name !== 'Any');
    expect(named('prognostic').toSorted()).toEqual(tcga);
    expect(named('cancer_category_rna').toSorted()).toEqual(tcga);
    expect(named('cancer_de_ms_cptac').toSorted()).toEqual(cptac);
  });

  it.each([
    ['Kidney Chromophobe', ['Kidney Chromophobe'], []],
    ['Rectum Adenocarcinoma', ['Rectum Adenocarcinoma'], []],
    ['Pancreatic ductal adenocarcinoma', [], ['Pancreatic ductal adenocarcinoma']],
    ['Renal cell carcinoma', [], ['Renal cell carcinoma']],
    // TCGA and CPTAC spell this one differently.
    ['colon adenocarcinoma', ['Colon Adenocarcinoma'], ['Colon adenocarcinoma']],
  ])('are narrowed by one label, %s, to that label alone', (name, tcga, cptac) => {
    expect(labelsOf(name)).toMatchObject({ staining: undefined, tcga, cptac });
  });

  it.each([
    ['kidney cancer', 'renal cancer'],
    ['Gastric cancer', 'stomach cancer'],
    ['bladder cancer', 'urothelial cancer'],
    ['testicular cancer', 'testis cancer'],
    ['CRC', 'colorectal cancer'],
    ['bowel cancer', 'colorectal cancer'],
    [' Lung  Cancer ', 'lung cancer'],
  ])('are known by an everyday name: %j is %s', (name, plain) => {
    expect(labelsOf(name)).toEqual(labelsOf(plain));
  });

  it.each([
    ['LUAD', 'Lung Adenocarcinoma'],
    ['Lung AC', 'Lung Adenocarcinoma'],
    ['HCC', 'Liver Hepatocellular Carcinoma'],
    ['glioblastoma', 'Glioblastoma Multiforme'],
    ['colon cancer', 'Colon Adenocarcinoma'],
    ['PDAC', 'Pancreatic ductal adenocarcinoma'],
    ['clear cell renal cell carcinoma', 'Kidney Renal Clear Cell Carcinoma'],
  ])('are known by a code or a file label: %j is %s, never the abbreviation', (name, label) => {
    expect(labelsOf(name).name).toBe(label);
  });

  it('are split into tumor types, one for a label two datasets share', () => {
    const typesOf = (plain: string) => {
      const cancer = listCancers().find((entry) => entry.plain === plain);
      return cancer && listTumorTypes(cancer).map(({ name }) => name);
    };
    expect(typesOf('lung cancer')).toEqual(['Lung Adenocarcinoma', 'Lung Squamous Cell Carcinoma']);
    expect(typesOf('pancreatic cancer')).toEqual([
      'Pancreatic Adenocarcinoma',
      'Pancreatic ductal adenocarcinoma',
    ]);
    expect(typesOf('lymphoma')).toEqual([]);
  });

  it.each([
    ['pancreas cancer', ['pancreatic cancer']],
    ['gliomas of the brain', ['glioma']],
    ['breast tumour', ['breast cancer', 'Breast Invasive Carcinoma']],
    // The word cancer alone says nothing about which one is meant.
    ['spleen cancer', []],
    ['esophageal squamous cell carcinoma', []],
  ])('are a miss for one HPA lacks, with the names that could be meant: %s', (value, nearest) => {
    expect(resolveCancer(value)).toMatchObject({
      kind: 'miss',
      value,
      topic: 'cancers',
      nearest,
    });
  });
});
