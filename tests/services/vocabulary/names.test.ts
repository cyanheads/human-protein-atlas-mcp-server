/**
 * @fileoverview Tests for matching tissues, cell types, cell lines, diseases, and
 * other names to HPA's spelling, and for what is said about a name it lacks.
 * @module tests/services/vocabulary/names.test
 */

import { describe, expect, it } from 'vitest';
import { fold } from '@/services/vocabulary/fold.js';
import { withAliases } from '@/services/vocabulary/name-aliases.js';
import {
  createNameList,
  requireName,
  resolveName,
  unknownName,
} from '@/services/vocabulary/name-resolver.js';
import { resolvePictureNames } from '@/services/vocabulary/picture-names.js';
import {
  describeElsewhere,
  findPlace,
  groupMembers,
  multiplexFilter,
} from '@/services/vocabulary/places.js';
import { findStandIn } from '@/services/vocabulary/stand-ins.js';
import type { NameList } from '@/services/vocabulary/types.js';
import { BUNDLED_SNAPSHOT as snapshot } from '../../helpers/bundled-snapshot.js';
import { PLASMA_TSV } from '../../helpers/plasma-rows.js';

const { classes, keywords, locations, proteinClasses, values } = snapshot.names;

/** What a name is read as, and how. */
const read = (names: NameList, name: string) => {
  const found = names.find(name);
  return found && [found.entry.value, found.how];
};

/** Diseases of the plasma data as its file spells them. */
const DISEASES = createNameList(
  'diseases',
  withAliases([
    'Acute myeloid leukemia',
    'Amyotrophic Lateral Sclerosis',
    'Chronic lymphocytic leukemia',
    'Diffuse large B-cell lymphoma',
    'Hepatocellular cancer',
    'MASLD',
    'Nonalcoholic steatohepatitis',
    "Parkinson's disease",
    'Rheumatoid arthritis',
    'Sj\u00f6grens syndrome',
    'Systemic lupus erythematosus',
    'Type 2 diabetes',
  ]),
);

describe('the order of matching', () => {
  it('takes the exact spelling before the folded form, and that before an alias', () => {
    const names = createNameList('tissues', [
      { value: 'heart muscle', aliases: ['heart', 'cardiac wall'] },
      { value: 'Heart' },
      { value: 'T.T' },
      { value: 'TT' },
    ]);
    expect(read(names, 'heart muscle')).toEqual(['heart muscle', 'exact']);
    expect(read(names, 'Heart')).toEqual(['Heart', 'exact']);
    // Also an alias of the entry before it.
    expect(read(names, 'heart')).toEqual(['Heart', 'folded']);
    expect(read(names, 'Cardiac-wall')).toEqual(['heart muscle', 'alias']);
    expect(read(names, 'lung')).toBeUndefined();
  });

  it('reads the full form before one with or without an s', () => {
    const names = createNameList('cell_types', [{ value: 'NK cells' }, { value: 'NK cell' }]);
    expect(read(names, 'nk cell')).toEqual(['NK cell', 'folded']);
    expect(read(names, 'nk cells')).toEqual(['NK cells', 'folded']);
  });

  it('needs an exact spelling where two names fold to one form', () => {
    expect(read(values.cell_line_rna, 'TT')).toEqual(['TT', 'exact']);
    expect(read(values.cell_line_rna, 'T.T')).toEqual(['T.T', 'exact']);
    for (const name of ['tt', 't.t', 'T-T', 'T T']) {
      const match = resolveName(values.cell_line_rna, name);
      expect(match.kind).toBe('miss');
      expect(match.kind === 'miss' && match.nearest.slice(0, 2).sort()).toEqual(['T.T', 'TT']);
    }
  });
});

describe('a name in another form', () => {
  const { cell_line_rna, cell_type_rna, brain_cell_type_rna, immune_cell_rna, tissue_rna } = values;

  it.each([
    ['a space for a hyphen', cell_type_rna, 'T cells', 'T-cells'],
    ['a non-breaking hyphen', cell_type_rna, 't\u2011cells', 'T-cells'],
    ['an en dash', cell_type_rna, 'T\u2013cells', 'T-cells'],
    ['an accent as its own mark', cell_type_rna, 'Mu\u0308ller glia', 'M\u00fcller glia'],
    ['no accent', cell_type_rna, 'Muller glia', 'M\u00fcller glia'],
    ['no hyphen', cell_line_rna, 'HepG2', 'Hep-G2'],
    ['a hyphen and a space more', cell_line_rna, 'U-2 OS', 'U2OS'],
    [
      'a hyphen for an en dash',
      brain_cell_type_rna,
      'midbrain-hindbrain inhibitory neurons',
      'Midbrain\u2013hindbrain inhibitory neurons',
    ],
    ['no s at the end', cell_type_rna, 'hepatocyte', 'Hepatocytes'],
    ['an s at the end', tissue_rna, 'kidneys', 'kidney'],
    ['an s at the end', immune_cell_rna, 'Tregs', 'T-reg'],
    ['an s at the end, and a space', immune_cell_rna, 'NK cells', 'NK-cell'],
    ['capitals and spaces around it', tissue_rna, '  LIVER\u00a0', 'liver'],
    ['curly quotes around it', tissue_rna, '\u201cliver\u201d', 'liver'],
  ])('with %s is found', (_, names, name, value) => {
    expect(read(names, name)).toEqual([value, 'folded']);
  });

  it.each([
    'Sj\u00f6gren\u2019s syndrome',
    "Sjo\u0308gren's syndrome",
    'Sjogrens syndrome',
    'Sj\u00f6gren syndrome',
    'sjogren syndrome',
  ])('is found with or without a possessive: %j', (name) => {
    expect(DISEASES.find(name)?.entry.value).toBe('Sj\u00f6grens syndrome');
  });

  it.each(["Parkinson's disease", 'Parkinson\u2019s disease', 'parkinson disease'])(
    'is found whether HPA writes the possessive or not: %j',
    (name) => {
      expect(DISEASES.find(name)?.entry.value).toBe("Parkinson's disease");
      expect(keywords.disease.find(name)?.entry.value).toBe('Parkinson disease');
    },
  );

  it('is offered for a possessive written without its apostrophe', () => {
    expect(DISEASES.find('Parkinsons disease')?.entry.value).toBe("Parkinson's disease");
    const match = resolveName(keywords.disease, 'Parkinsons disease');
    expect(match.kind === 'miss' && match.nearest[0]).toBe('Parkinson disease');
  });

  it('leads back to every name HPA uses, but for one pair of cell lines', () => {
    const forms = [
      (name: string) => name.toUpperCase(),
      (name: string) => name.normalize('NFD'),
      (name: string) => name.replaceAll(' ', '-'),
      (name: string) => name.replaceAll('-', ' '),
      (name: string) => name.replaceAll('-', '\u2011'),
      (name: string) => name.replaceAll('-', '\u2013'),
      (name: string) => name.replaceAll("'", '\u2019'),
    ];
    const lists = [
      ...Object.values(values),
      ...Object.values(classes),
      ...Object.values(keywords),
      locations,
      proteinClasses,
    ];
    const lost = lists.flatMap((names) =>
      names.entries.flatMap(({ value }) =>
        forms.flatMap((form) => (names.find(form(value))?.entry.value === value ? [] : value)),
      ),
    );
    expect(lost).toEqual([]);
  });

  it('is shared by two pairs of names only', () => {
    const pairsIn = (names: readonly string[]) =>
      Object.values(Object.groupBy(new Set(names), fold)).filter((same) => same && same.length > 1);
    expect(pairsIn(values.cell_line_rna.entries.map(({ value }) => value))).toEqual([
      ['T.T', 'TT'],
    ]);
    const shared = Array.from(snapshot.fields.values()).flatMap(({ name, slots }) =>
      slots.flatMap((slot) => pairsIn(slot.values ?? []).map((pair) => [name, pair])),
    );
    expect(shared).toEqual([['nr_transcripts', ['10', '>10']]]);
  });
});

describe('an everyday name', () => {
  it.each([
    [values.tissue_rna, 'heart', 'heart muscle'],
    [values.tissue_rna, 'bladder', 'urinary bladder'],
    [values.tissue_rna, 'thyroid', 'thyroid gland'],
    [values.tissue_rna, 'adrenal', 'adrenal gland'],
    [values.tissue_rna, 'Pituitary', 'pituitary gland'],
    [values.tissue_rna, 'parathyroid', 'parathyroid gland'],
    [values.tissue_rna, 'fat', 'adipose tissue'],
    [values.tissue_protein_ihc, 'heart', 'heart muscle'],
    [values.immune_cell_rna, 'PBMC', 'total PBMC'],
    [values.immune_cell_rna, '\u03b3\u03b4 T cells', 'gdT-cell'],
    [values.immune_cell_rna, 'gamma-delta T cell', 'gdT-cell'],
    [values.cell_type_protein_ms, 'CD8+ T cells', 'CD8 T-cells'],
    [values.cell_type_protein_ms, 'CD4+ T-cell', 'CD4 T-cells'],
    [locations, 'cell surface', 'Plasma membrane'],
    [DISEASES, 'ALS', 'Amyotrophic Lateral Sclerosis'],
    [DISEASES, 'SLE', 'Systemic lupus erythematosus'],
    [DISEASES, 'CLL', 'Chronic lymphocytic leukemia'],
    [DISEASES, 'AML', 'Acute myeloid leukemia'],
    [DISEASES, 'DLBCL', 'Diffuse large B-cell lymphoma'],
    [DISEASES, 'HCC', 'Hepatocellular cancer'],
    [DISEASES, 'NASH', 'Nonalcoholic steatohepatitis'],
    [DISEASES, 'MASH', 'Nonalcoholic steatohepatitis'],
    [DISEASES, 'NAFLD', 'MASLD'],
    [DISEASES, 'nonalcoholic fatty liver disease', 'MASLD'],
    [DISEASES, 'Non-alcoholic fatty liver disease', 'MASLD'],
    [DISEASES, 'metabolic dysfunction-associated steatotic liver disease', 'MASLD'],
    [DISEASES, 'Metabolic dysfunction\u2013associated steatotic liver disease', 'MASLD'],
    [DISEASES, 'RA', 'Rheumatoid arthritis'],
    [DISEASES, "Lou Gehrig's disease", 'Amyotrophic Lateral Sclerosis'],
    [DISEASES, 'Lou Gehrig\u2019s disease', 'Amyotrophic Lateral Sclerosis'],
    [DISEASES, 'Lou Gehrig disease', 'Amyotrophic Lateral Sclerosis'],
    [DISEASES, "Sj\u00f6gren's disease", 'Sj\u00f6grens syndrome'],
    [DISEASES, 'Sj\u00f6gren disease', 'Sj\u00f6grens syndrome'],
    [values.cell_type_rna, 'AT1 cells', 'Alveolar cells type 1'],
    [values.cell_type_rna, 'AT1 cell', 'Alveolar cells type 1'],
    [values.cell_type_rna, 'type I pneumocytes', 'Alveolar cells type 1'],
    [values.cell_type_rna, 'type 1 pneumocytes', 'Alveolar cells type 1'],
    [values.cell_type_rna, 'AT2 cells', 'Alveolar cells type 2'],
    [values.cell_type_rna, 'type II pneumocytes', 'Alveolar cells type 2'],
    [values.cell_type_rna, 'type 2 pneumocytes', 'Alveolar cells type 2'],
    [values.cell_type_protein_ms, 'AT2 cells', 'Alveolar cells type 2'],
    [values.cell_type_rna, 'OPCs', 'Oligodendrocyte progenitor cells'],
    [values.cell_type_rna, 'oligodendrocyte precursor cells', 'Oligodendrocyte progenitor cells'],
    [values.cell_type_rna, 'ILCs', 'Innate lymphoid cells'],
    [values.cell_type_rna, 'RPE cells', 'Retinal pigment epithelial cells'],
    [values.cell_type_rna, 'VSMCs', 'Vascular smooth muscle cells'],
    [values.cell_type_rna, 'fat cells', 'Adipocytes'],
    [classes.cell_type_group_rna, 'fat cells', 'Adipocytes'],
    [classes.cell_line_rna, 'urothelial cancer', 'Bladder cancer'],
    [classes.cell_line_rna, 'cholangiocarcinoma', 'Bile duct cancer'],
    [classes.cell_line_rna, 'oesophageal cancer', 'Esophageal cancer'],
    [classes.cell_line_rna, 'breast carcinoma', 'Breast cancer'],
  ])('is an alias of the one it means: %#', (names, name, value) => {
    expect(read(names, name)).toEqual([value, 'alias']);
  });

  it('indexes unpossessed forms of possessive aliases in createNameList', () => {
    const list = createNameList('diseases', [
      { value: 'Amyotrophic Lateral Sclerosis', aliases: ["Lou Gehrig's disease"] },
      { value: 'Sj\u00f6grens syndrome', aliases: ["Sj\u00f6gren's disease"] },
    ]);
    for (const typed of [
      "Lou Gehrig's disease",
      'Lou Gehrig\u2019s disease',
      'Lou Gehrigs disease',
      'Lou Gehrig disease',
    ]) {
      expect(read(list, typed)).toEqual(['Amyotrophic Lateral Sclerosis', 'alias']);
    }
    for (const typed of [
      "Sj\u00f6gren's disease",
      'Sj\u00f6gren\u2019s disease',
      'Sjogrens disease',
      'Sj\u00f6gren disease',
      'sjogren disease',
    ]) {
      expect(read(list, typed)).toEqual(['Sj\u00f6grens syndrome', 'alias']);
    }
  });

  it('has zero alias collisions across every snapshot list and all 72 plasma diseases', () => {
    const allDiseases = createNameList(
      'diseases',
      withAliases(
        new Set(
          PLASMA_TSV.trim()
            .split('\n')
            .slice(1)
            .map((line) => line.split('\t')[3] ?? ''),
        ),
      ),
    );
    expect(allDiseases.entries).toHaveLength(72);
    const allLists = [
      ...Object.values(values),
      ...Object.values(classes),
      ...Object.values(keywords),
      locations,
      proteinClasses,
      snapshot.names.multiplexTissues,
      snapshot.names.multiplexCellTypes,
      snapshot.names.stainedCellTypes,
      allDiseases,
    ];
    for (const names of allLists) {
      for (const { value, aliases = [] } of names.entries) {
        for (const alias of aliases) {
          expect([names.topic, alias, names.find(alias)?.entry.value]).toEqual([
            names.topic,
            alias,
            value,
          ]);
        }
      }
    }
  });

  it('is read as itself where a source has that very name', () => {
    expect(read(values.tissue_protein_ihc, 'hippocampus')).toEqual(['hippocampus', 'exact']);
    expect(read(values.tissue_rna, 'hippocampus')).toEqual(['hippocampal formation', 'alias']);
  });

  it.each(['muscle', 'uterus', 'neurons'])('stays unknown when it fits several: %s', (name) => {
    for (const names of [values.tissue_rna, values.tissue_protein_ihc, values.cell_type_rna]) {
      expect(names.find(name)).toBeUndefined();
    }
  });

  it('never means two names of one list', () => {
    for (const names of [...Object.values(values), ...Object.values(classes), DISEASES]) {
      for (const { value, aliases = [] } of names.entries) {
        for (const alias of aliases) {
          const found = names.find(alias)?.entry.value;
          expect([alias, found]).toEqual([alias, value]);
        }
      }
    }
  });
});

describe('a numbered sample', () => {
  it.each([
    ['endometrium 1', 'endometrium'],
    ['skin 1', 'skin'],
    ['Stomach 1', 'stomach'],
  ])('%j means the plain tissue in RNA and staining', (name, value) => {
    expect(read(values.tissue_rna, name)).toEqual([value, 'alias']);
    expect(read(values.tissue_protein_ihc, name)).toEqual([value, 'alias']);
  });

  it.each([
    ['endometrium 2', 'endometrium'],
    ['skin 2', 'skin'],
    ['stomach 2', 'stomach'],
  ])('%j, the second one, is known to staining alone', (name, value) => {
    expect(read(values.tissue_protein_ihc, name)).toEqual([value, 'alias']);
    expect(values.tissue_rna.find(name)).toBeUndefined();
  });

  it.each(['soft tissue 1', 'soft tissue 2'])('%j is known to staining', (name) => {
    expect(read(values.tissue_protein_ihc, name)).toEqual(['soft tissue', 'alias']);
  });

  it('is known where a class is asked for', () => {
    expect(read(classes.tissue_rna, 'skin 1')).toEqual(['Skin', 'alias']);
    expect(classes.tissue_rna.find('skin 2')).toBeUndefined();
  });

  it('is unknown where the source has one sample, and to a tissue without a second', () => {
    for (const names of [values.tissue_protein_ms, values.tissue_rna_gtex, values.tissue_rna_hpa]) {
      expect(names.find('skin 1')).toBeUndefined();
      expect(names.find('stomach 1')).toBeUndefined();
    }
    expect(values.tissue_rna.find('liver 1')).toBeUndefined();
    expect(values.tissue_protein_ihc.find('skin 3')).toBeUndefined();
  });

  it('is told from a cell type that has a number in its name', () => {
    expect(read(values.cell_type_protein_ms, 'alveolar cells type 1')).toEqual([
      'Alveolar cells type 1',
      'folded',
    ]);
    expect(values.cell_type_protein_ms.find('alveolar cells type')).toBeUndefined();
  });
});

describe('a name HPA lacks', () => {
  const miss = (names: NameList, name: string) => {
    const match = resolveName(names, name);
    if (match.kind === 'hit') throw new Error(`${name} was found as ${match.entry.value}.`);
    return match;
  };

  it.each(['beta cells', 'beta-cell', '\u03b2 cells', 'Alpha cells', 'delta cells', 'PP cells'])(
    'leads to the islet type that pools it: %j',
    (name) => {
      expect(miss(values.cell_type_rna, name)).toEqual({
        kind: 'miss',
        value: name,
        topic: 'cell_types',
        holds: '155 single-cell types',
        nearest: ['Pancreatic islet cells'],
        note: 'Pancreatic islet cells is the nearest and pools alpha, beta, and delta cells.',
      });
    },
  );

  it.each([
    ['CD8+ T cells', ['naive CD8 T-cell', 'memory CD8 T-cell']],
    ['CD8 T-cell', ['naive CD8 T-cell', 'memory CD8 T-cell']],
    ['cytotoxic T cells', ['naive CD8 T-cell', 'memory CD8 T-cell']],
    ['CD4+ T cells', ['naive CD4 T-cell', 'memory CD4 T-cell']],
  ])('leads to the kinds of T cell: %j', (name, nearest) => {
    expect(miss(values.immune_cell_rna, name)).toMatchObject({
      nearest,
      note: `HPA holds these T cells separately here: ${nearest.join(' and ')}.`,
    });
  });

  it('is like the names that have its word without a plus sign', () => {
    expect(miss(values.immune_cell_rna, 'CD8+ lymphocytes').nearest.slice(0, 2).sort()).toEqual([
      'memory CD8 T-cell',
      'naive CD8 T-cell',
    ]);
  });

  it.each([
    [values.cell_type_rna, 'dendritic cells', ['cDCs', 'pDCs']],
    [values.cell_type_rna, 'Dendritic cell', ['cDCs', 'pDCs']],
    [values.immune_cell_rna, 'DCs', ['myeloid DC', 'plasmacytoid DC']],
  ])('leads to the kinds of dendritic cell: %#', (names, name, nearest) => {
    expect(miss(names, name)).toMatchObject({
      nearest,
      note: `HPA holds kinds of dendritic cell separately: ${nearest.join(' and ')}.`,
    });
  });

  it.each(['red blood cells', 'Red blood cell', 'RBCs'])(
    'is another word for one it has: %j',
    (name) => {
      expect(read(values.cell_type_rna, name)).toEqual(['Erythrocytes', 'alias']);
    },
  );

  it.each([values.tissue_rna, values.tissue_protein_ihc, values.tissue_rna_hpa])(
    'leads to the parts of the uterus: %#',
    (names) => {
      expect(miss(names, 'uterus')).toMatchObject({
        nearest: ['endometrium', 'cervix'],
        note: 'HPA holds parts of the uterus separately: endometrium and cervix.',
      });
    },
  );

  it('leads to the parts of the small intestine where a source has only those', () => {
    expect(miss(values.tissue_protein_ms, 'small intestine')).toMatchObject({
      nearest: ['duodenum', 'jejunum', 'ileum'],
      note: 'Of the small intestine, HPA holds duodenum, jejunum, and ileum here.',
    });
    expect(read(values.tissue_rna, 'small intestine')).toEqual(['small intestine', 'exact']);
    expect(read(values.tissue_rna, 'small bowel')).toEqual(['small intestine', 'alias']);
  });

  it('names every part of the intestine a source has', () => {
    expect(miss(values.tissue_protein_ms, 'gut').nearest).toEqual([
      'duodenum',
      'jejunum',
      'ileum',
      'colon',
    ]);
  });

  it.each(['large intestine', 'Large bowel'])(
    'leads from %j to the colon and rectum, not to the small intestine',
    (name) => {
      expect(miss(values.tissue_rna, name)).toMatchObject({
        nearest: ['colon', 'rectum'],
        note: 'Of the large intestine, HPA holds colon and rectum here.',
      });
      expect(miss(values.tissue_protein_ms, name).nearest).toEqual(['colon']);
    },
  );

  it.each(['blood', 'whole blood', 'White blood cells', 'leukocytes'])(
    'leads from %j to the sorted immune cells',
    (name) => {
      expect(miss(values.immune_cell_rna, name)).toMatchObject({
        topic: 'immune_cells',
        nearest: ['total PBMC'],
        note: 'HPA measured sorted blood cells and total PBMC, not whole blood. immune_cell_rna holds them.',
      });
    },
  );

  it('leads to the brain regions the source has', () => {
    expect(miss(values.tissue_rna, 'brain')).toMatchObject({
      nearest: ['cerebral cortex', 'cerebellum', 'hippocampal formation'],
      note: 'Brain regions are held separately here, such as cerebral cortex, cerebellum, hippocampal formation.',
    });
    expect(miss(values.tissue_protein_ihc, 'whole brain').nearest).toEqual([
      'cerebral cortex',
      'cerebellum',
      'hippocampus',
      'caudate',
    ]);
    // GTEx measured the brain as a whole.
    expect(read(values.tissue_rna_gtex, 'Brain')).toEqual(['brain', 'folded']);
  });

  it.each(['liver cancer', 'Liver cancers'])(
    'leads to the one liver cancer among the diseases: %j',
    (name) => {
      expect(miss(DISEASES, name)).toMatchObject({
        topic: 'diseases',
        nearest: ['Hepatocellular cancer'],
        note: 'Hepatocellular cancer is the one liver cancer HPA holds here.',
      });
      // Among the cancers and the cell line groups it is a name of its own.
      expect(classes.cell_line_rna.find(name)?.entry.value).toBe('Liver cancer');
    },
  );

  it('leads to the parts of a cell that HPA names', () => {
    expect(miss(locations, 'cytoplasm').nearest).toEqual(['Cytosol']);
    expect(miss(locations, 'nucleus').nearest).toEqual([
      'Nucleoplasm',
      'Nuclear speckles',
      'Nuclear bodies',
      'Nucleoli',
      'Nuclear membrane',
    ]);
  });

  it('refuses HSCs with a hint naming both hematopoietic stem cells and hepatic stellate cells', () => {
    for (const typed of ['HSCs', 'HSC']) {
      expect(miss(values.cell_type_rna, typed)).toMatchObject({
        topic: 'cell_types',
        nearest: ['Hematopoietic stem cells', 'Hepatic stellate cells'],
        note: expect.stringContaining('Hematopoietic stem cells'),
      });
    }
  });

  it.each([
    ['melanoma', ['Skin cancer']],
    ['glioblastoma', ['Brain cancer']],
    ['endometrial cancer', ['Uterine cancer']],
    ['colon cancer', ['Colorectal cancer']],
    ['osteosarcoma', ['Bone cancer']],
    ['NSCLC', ['Lung cancer']],
    ['DLBCL', ['Lymphoma']],
    ['CML', ['Leukemia']],
    ['TNBC', ['Breast cancer']],
    ['PDAC', ['Pancreatic cancer']],
    ['HCC', ['Liver cancer']],
    ['RCC', ['Kidney cancer']],
  ])(
    'points cell_lines class misses like %s to the broader cell-line group without remapping',
    (typed, nearest) => {
      const m = miss(classes.cell_line_rna, typed);
      expect(m.topic).toBe('cell_lines');
      expect(m.nearest).toEqual(nearest);
      expect(m.note).toContain(nearest[0]);
      // Individual cell-line value lists do not hold group names, so the hint does not fire there.
      expect(miss(values.cell_line_rna, typed).note).toBeUndefined();
    },
  );

  it('keeps disease-scoped hints from firing on cell_lines', () => {
    expect(read(classes.cell_line_rna, 'uterine cancer')).toEqual(['Uterine cancer', 'folded']);
  });

  it('comes with names that share a word before names with fewer edits', () => {
    const names = createNameList(
      'tissues',
      ['narrow', 'yellow bone marrow', 'liver', 'lung', 'skin'].map((value) => ({ value })),
    );
    expect(miss(names, 'marrow').nearest).toEqual(['yellow bone marrow', 'narrow']);
    expect(miss(values.tissue_rna, 'muscle').nearest).toEqual([
      'heart muscle',
      'skeletal muscle',
      'smooth muscle',
    ]);
  });

  it('comes with at most five names, the fewest edits first', () => {
    const names = createNameList(
      'cell_lines',
      ['HAP9', 'HAP88', 'HAP2', 'HAP3', 'HAP4', 'HAP5'].map((value) => ({ value })),
    );
    expect(miss(names, 'HAP8').nearest).toEqual(['HAP9', 'HAP88', 'HAP2', 'HAP3', 'HAP4']);
    expect(miss(values.tissue_rna, 'livr').nearest).toEqual(['liver']);
  });

  it('is not like a name for a word that many of them have', () => {
    expect(miss(values.cell_type_rna, 'extraordinary quokka cells').nearest).toEqual([]);
    expect(miss(values.cell_type_rna, 'extraordinary islet cells').nearest).toEqual([
      'Pancreatic islet cells',
    ]);
  });

  it.each(['', '  ', '\u2014', 'xyzzy'])('can be like none of them: %j', (name) => {
    expect(miss(values.tissue_rna, name)).toEqual({
      kind: 'miss',
      value: name,
      topic: 'tissues',
      holds: '51 tissues of tissue_rna',
      nearest: [],
    });
  });
});

describe('the error about a name', () => {
  it('says what the list holds, what is close, and where the names are', () => {
    expect(() => requireName(values.tissue_rna, 'livr', 'focus')).toThrow(
      expect.objectContaining({
        message:
          '"livr" is not one of the 51 tissues of tissue_rna. Did you mean liver? hpa_list_reference lists the accepted names under topic tissues.',
        data: {
          reason: 'unknown_name',
          field: 'focus',
          value: 'livr',
          topic: 'tissues',
          nearest: ['liver'],
        },
      }),
    );
  });

  it('explains instead of guessing where HPA splits or pools a name', () => {
    const match = resolveName(values.tissue_rna, 'womb');
    expect(match.kind === 'miss' && unknownName('focus', match, 'Ask elsewhere.').message).toBe(
      '"womb" is not one of the 51 tissues of tissue_rna. HPA holds parts of the uterus separately: endometrium and cervix. Ask elsewhere. hpa_list_reference lists the accepted names under topic tissues.',
    );
  });

  it('needs neither a name nearby nor a count', () => {
    const names = createNameList('diseases', [{ value: 'Malaria' }]);
    expect(() => requireName(names, 'xyzzy', 'disease')).toThrow(
      '"xyzzy" is not a name HPA uses here. hpa_list_reference lists the accepted names under topic diseases.',
    );
  });

  it('is not raised for a name that is found', () => {
    expect(requireName(values.tissue_rna, 'heart', 'focus')).toMatchObject({
      kind: 'hit',
      how: 'alias',
      entry: { value: 'heart muscle' },
    });
  });
});

describe('where else a name is held', () => {
  it('is said for every source that has it', () => {
    expect(describeElsewhere(snapshot, 'liver', 'values')).toBe(
      'tissue_rna has "liver", tissue_protein_ms has "liver", and tissue_protein_ihc has "liver".',
    );
    expect(describeElsewhere(snapshot, 'hepatocyte', 'classes')).toBe(
      'cell_type_rna has "Hepatocytes", cell_type_protein_ms has "Hepatocytes", and cell_type_group_rna has "Hepatocytes".',
    );
  });

  it('includes the filter that separates a pooled cell type', () => {
    expect(describeElsewhere(snapshot, ' beta cells ', 'classes')).toBe(
      'For beta cells alone, pass stained_cell_type { tissue: "Pancreas", cell_type: "Beta cells" }.',
    );
    expect(multiplexFilter(snapshot, 'ionocytes')).toBe(
      'stained_cell_type { tissue: "Salivary gland", cell_type: "Ionocytes" }',
    );
    expect(multiplexFilter(snapshot, 'liver')).toBeUndefined();
  });

  it('is nothing for a name no source has', () => {
    expect(describeElsewhere(snapshot, 'xyzzy', 'classes')).toBeUndefined();
    expect(describeElsewhere(snapshot, 'xyzzy', 'values')).toBeUndefined();
  });

  it('is elevated_in for a value limit on a name HPA only classes', () => {
    expect(describeElsewhere(snapshot, 'granulocytes', 'values')).toBe(
      'elevated_in takes "Granulocytes" with source immune_lineage_rna.',
    );
  });
});

describe('the columns behind a name', () => {
  const columnsOf = (...args: [source: Parameters<typeof findPlace>[1], name: string]) =>
    findPlace(snapshot, ...args)?.columns.map(({ column }) => column);

  it('are one for a name with a value, in whatever letter case the class list has it', () => {
    expect(findPlace(snapshot, 'tissue_rna', 'Liver')).toEqual({
      source: 'tissue_rna',
      name: 'liver',
      columns: [{ column: 't_RNA_liver', header: 'Tissue RNA - liver [nTPM]', name: 'liver' }],
    });
    expect(columnsOf('tissue_rna', 'skin')).toEqual(['t_RNA_skin_1']);
    expect(columnsOf('tissue_protein_ms', 'stomach')).toEqual(['t_ms_Stomach']);
  });

  it("are a tissue's overall level for staining", () => {
    expect(columnsOf('tissue_protein_ihc', 'skin')).toEqual(['t_APE_skin']);
  });

  it('are those of every member for a group', () => {
    expect(columnsOf('tissue_rna', 'Intestine')).toEqual([
      't_RNA_colon',
      't_RNA_duodenum',
      't_RNA_rectum',
      't_RNA_small_intestine',
    ]);
    expect(findPlace(snapshot, 'cell_line_rna', 'Adrenocortical cancer')?.columns).toEqual([
      {
        column: 'cell_RNA_adrenocortical_cancer',
        header: 'Cell line RNA - HCC1576 [nTPM]',
        name: 'HCC1576',
        group: 'Adrenocortical cancer',
      },
    ]);
  });

  it('are none where HPA has a class and no value', () => {
    expect(findPlace(snapshot, 'cancer_rna', 'Lung Adenocarcinoma')).toBeUndefined();
    expect(findPlace(snapshot, 'cell_type_group_rna', 'Hepatocytes')).toBeUndefined();
    expect(findPlace(snapshot, 'immune_lineage_rna', 'T-cells')).toBeUndefined();
  });

  it('lead to no members for a name that is no group', () => {
    expect(groupMembers(snapshot, 'tissue_rna', 'Liver')).toEqual([]);
    expect(groupMembers(snapshot, 'tissue_protein_ms', 'Lymphoid tissue')).toEqual([
      'lymph node',
      'spleen',
    ]);
  });
});

describe('what to ask a source that lacks a tissue', () => {
  it.each([
    ['tissue_rna_gtex', 'colon', 'intestine'],
    ['tissue_rna_gtex', 'tonsil', 'lymphoid tissue'],
    ['tissue_rna_gtex', 'cerebellum', 'brain'],
    ['tissue_rna_gtex', 'pons', 'brain'],
    ['cell_type_rna', 'liver', 'Hepatocytes'],
    ['cell_type_rna', 'heart', 'Cardiomyocytes'],
    ['tissue_protein_ihc', 'hippocampal formation', 'hippocampus'],
  ] as const)('is in %s, for %s, %s', (source, tissue, standIn) => {
    expect(findStandIn(snapshot, source, tissue)).toBe(standIn);
  });

  it.each([
    // Neither organ is mostly one cell type.
    ['cell_type_rna', 'pancreas'],
    ['cell_type_rna', 'kidney'],
    ['tissue_rna_gtex', 'gallbladder'],
    ['tissue_rna', 'beta cells'],
  ] as const)('is nothing in %s for %s', (source, name) => {
    expect(findStandIn(snapshot, source, name)).toBeUndefined();
  });
});

describe('the names pictures go by', () => {
  it('are those of the kind of picture, each once', () => {
    expect(resolvePictureNames(snapshot, 'tissue', ['heart', 'skin 1', 'Skin'])).toEqual([
      'heart muscle',
      'skin',
    ]);
    expect(resolvePictureNames(snapshot, 'cancer', ['kidney cancer', 'Lung cancer'])).toEqual([
      'renal cancer',
      'lung cancer',
    ]);
    expect(resolvePictureNames(snapshot, 'multiplex', ['testis'])).toEqual(['Testis']);
    expect(resolvePictureNames(snapshot, 'cell', ['U-2 OS', 'BJ', 'sperm'])).toEqual([
      'U2OS',
      'BJ [Human fibroblast]',
      'Sperm',
    ]);
  });

  it('include a cell line that has RNA and no picture', () => {
    expect(resolvePictureNames(snapshot, 'cell', ['HuCC-T1'])).toEqual(['HuCC-T1']);
  });

  it("don't read a narrower tumor as the cancer HPA stained", () => {
    expect(() => resolvePictureNames(snapshot, 'cancer', ['Lung Adenocarcinoma'])).toThrow(
      expect.objectContaining({
        message:
          '"Lung Adenocarcinoma" is not one of the 20 cancers HPA stained. HPA\'s tumor pictures are under lung cancer, with the diagnosis of each patient beside them. hpa_list_reference lists the accepted names under topic cancers.',
        data: expect.objectContaining({ reason: 'unknown_name', nearest: ['lung cancer'] }),
      }),
    );
  });

  it('are an error that names every unknown one', () => {
    expect(() => resolvePictureNames(snapshot, 'multiplex', ['Kidney', 'liver', 'lung'])).toThrow(
      '"liver" is not one of the 9 tissues with multiplex staining. Nor is "lung" a name of this kind.',
    );
  });
});
