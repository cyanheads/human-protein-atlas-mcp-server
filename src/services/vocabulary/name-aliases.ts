/**
 * @fileoverview Everyday names for HPA's, written by hand: those that mean one
 * HPA name exactly, and those that HPA splits or pools, which get an explanation.
 * @module services/vocabulary/name-aliases
 */

import { everyOne } from '@/utils/word-lists.js';
import { fold } from './fold.js';
import type { NameEntry, NameList, ReferenceTopic } from './types.js';

const ISLET_NAMES = ['islets', 'islet cells', 'islets of Langerhans'];

/** By HPA's own name. An alias applies in every list that holds the name, and never means two. */
const ALIASES: ReadonlyMap<string, readonly string[]> = new Map(
  (
    [
      // Tissues
      ['heart muscle', ['heart']],
      ['urinary bladder', ['bladder']],
      ['thyroid gland', ['thyroid']],
      ['adrenal gland', ['adrenal']],
      ['pituitary gland', ['pituitary']],
      ['parathyroid gland', ['parathyroid']],
      ['adipose tissue', ['fat', 'adipose']],
      ['esophagus', ['oesophagus']],
      ['hippocampal formation', ['hippocampus']],
      ['small intestine', ['small bowel']],
      // Class groups of tissues, which GTEx has as tissues
      ['Brain', ['whole brain']],
      ['Intestine', ['bowel', 'gut']],
      // Cell types
      ['T-reg', ['regulatory T cells', 'Treg cells']],
      ['gdT-cell', ['gamma delta T cells']],
      ['CD4 T-cells', ['CD4+ T cells']],
      ['CD8 T-cells', ['CD8+ T cells']],
      ['total PBMC', ['PBMC']],
      ['NK-cell', ['natural killer cells']],
      ['NK-cells', ['natural killer cells']],
      ['pDCs', ['plasmacytoid dendritic cells']],
      ['plasmacytoid DC', ['plasmacytoid dendritic cells']],
      ['cDCs', ['conventional dendritic cells']],
      ['Erythrocytes', ['red blood cells', 'RBCs']],
      ['Pancreatic islet cells', ['pancreatic islets', ...ISLET_NAMES]],
      ['Pancreatic islets', ['pancreatic islet cells', ...ISLET_NAMES]],
      ['Alveolar cells type 1', ['AT1 cells', 'type I pneumocytes', 'type 1 pneumocytes']],
      ['Alveolar cells type 2', ['AT2 cells', 'type II pneumocytes', 'type 2 pneumocytes']],
      ['Oligodendrocyte progenitor cells', ['OPCs', 'oligodendrocyte precursor cells']],
      ['Innate lymphoid cells', ['ILCs']],
      ['Retinal pigment epithelial cells', ['RPE cells']],
      ['Vascular smooth muscle cells', ['VSMCs']],
      ['Adipocytes', ['fat cells']],
      // Cell line groups
      ['Bile duct cancer', ['cholangiocarcinoma']],
      ['Bladder cancer', ['urothelial cancer']],
      ['Esophageal cancer', ['oesophageal cancer']],
      ['Gastric cancer', ['stomach cancer']],
      ['Kidney cancer', ['renal cancer']],
      ['Leukemia', ['leukaemia']],
      ['Testis cancer', ['testicular cancer']],
      // Diseases
      ['Abdominal aortic aneurysm', ['AAA']],
      ['Acute coronary syndrome', ['ACS']],
      ['Acute myeloid leukemia', ['AML', 'acute myeloid leukaemia']],
      ['Alcohol-related liver disease', ['ARLD', 'ALD', 'alcoholic liver disease']],
      ['Amyotrophic lateral sclerosis', ['ALS', "Lou Gehrig's disease"]],
      ['Bipolar disorder', ['manic depression']],
      ['Breast cancer', ['breast carcinoma']],
      ['Breast ductal carcinoma in situ', ['DCIS', 'ductal carcinoma in situ']],
      ['Cerebral venous thrombosis', ['CVT', 'CVST', 'cerebral venous sinus thrombosis']],
      ['Chronic lymphocytic leukemia', ['CLL', 'chronic lymphocytic leukaemia']],
      ['Colorectal cancer', ['CRC', 'bowel cancer']],
      ['Coronary artery disease', ['CAD']],
      ['Dengue fever', ['dengue']],
      ['Diffuse large B-cell lymphoma', ['DLBCL']],
      ['HIV', ['HIV infection']],
      ['Hepatocellular cancer', ['HCC', 'hepatocellular carcinoma']],
      ['Influenza', ['flu']],
      [
        'MASLD',
        [
          // The name it had until 2023.
          'NAFLD',
          'nonalcoholic fatty liver disease',
          'metabolic dysfunction-associated steatotic liver disease',
        ],
      ],
      ['Multiple sclerosis', ['MS']],
      ['Myeloma', ['multiple myeloma']],
      [
        'Nonalcoholic steatohepatitis',
        ['NASH', 'MASH', 'metabolic dysfunction-associated steatohepatitis'],
      ],
      ["Parkinson's disease", ['PD']],
      ['Pituitary neuroendocrine tumor', ['PitNET', 'pituitary adenoma']],
      ['Psoriatic arthritis', ['PsA']],
      ['Rheumatoid arthritis', ['RA']],
      ['Sjögrens syndrome', ['Sjögren syndrome', "Sjögren's disease"]],
      ['Stomach cancer', ['gastric cancer']],
      ['Systemic lupus erythematosus', ['SLE', 'lupus']],
      ['Systemic sclerosis', ['SSc', 'systemic scleroderma']],
      ['Tuberculosis', ['TB']],
      [
        'Type 2 diabetes',
        [
          'T2D',
          'T2DM',
          'type 2 diabetes mellitus',
          'type II diabetes',
          'type II diabetes mellitus',
        ],
      ],
      // Places in the cell
      ['Endoplasmic reticulum', ['ER']],
      ['Golgi apparatus', ['Golgi']],
      ['Mitochondria', ['mitochondrion']],
      ['Nucleoli', ['nucleolus']],
      ['Plasma membrane', ['cell membrane', 'cell surface']],
      // Protein classes
      ['G-protein coupled receptors', ['GPCRs']],
      ['Predicted intracellular proteins', ['intracellular proteins']],
      ['Predicted membrane proteins', ['membrane proteins']],
      ['Predicted secreted proteins', ['secreted proteins']],
    ] as const
  ).map(([value, aliases]) => [fold(value), aliases]),
);

/** Name entries for HPA's spellings, each with the aliases it has. */
export const withAliases = (values: Iterable<string>): NameEntry[] =>
  Array.from(values, (value) => withAlias({ value }));

export function withAlias(entry: NameEntry): NameEntry {
  const aliases = ALIASES.get(fold(entry.value));
  return aliases ? { ...entry, aliases } : entry;
}

interface NameHint {
  /** What a caller might ask for. */
  readonly asked: readonly string[];
  /** Names to offer, the ones the list holds. */
  readonly nearest: readonly string[];
  readonly note: (nearest: readonly string[]) => string;
  readonly topic: ReferenceTopic;
}

const HINTS: readonly NameHint[] = [
  {
    topic: 'cell_types',
    asked: ['alpha cells', 'beta cells', 'delta cells', 'epsilon cells', 'PP cells'],
    nearest: ['Pancreatic islet cells', 'Pancreatic islets'],
    note: ([islets]) => `${islets} is the nearest and pools alpha, beta, and delta cells.`,
  },
  {
    topic: 'cell_types',
    asked: ['HSCs'],
    nearest: ['Hematopoietic stem cells', 'Hepatic stellate cells'],
    note: (kinds) => `HSCs can mean ${kinds.join(' or ')}.`,
  },
  ...(['cell_types', 'immune_cells'] as const).map((topic) => ({
    topic,
    asked: ['dendritic cells', 'DCs'],
    nearest: ['cDCs', 'pDCs', 'myeloid DC', 'plasmacytoid DC'],
    note: (kinds: readonly string[]) =>
      `HPA holds kinds of dendritic cell separately: ${kinds.join(' and ')}.`,
  })),
  ...[
    { kind: 'CD8', asked: ['CD8 T cells', 'CD8+ T cells', 'cytotoxic T cells'] },
    { kind: 'CD4', asked: ['CD4 T cells', 'CD4+ T cells', 'helper T cells'] },
  ].map(({ asked, kind }) => ({
    topic: 'immune_cells' as const,
    asked,
    nearest: [`naive ${kind} T-cell`, `memory ${kind} T-cell`],
    note: (kinds: readonly string[]) =>
      `HPA holds these T cells separately here: ${kinds.join(' and ')}.`,
  })),
  // Names that a source holds only by kind, beside others that hold them whole.
  ...[
    {
      topic: 'cell_types' as const,
      asked: ['endothelial cells'],
      nearest: ['Vascular endothelial cells', 'Lymphatic endothelial cells'],
    },
    {
      topic: 'cell_types' as const,
      asked: ['neurons', 'neuronal cells'],
      nearest: ['Brain excitatory neurons', 'Brain inhibitory neurons', 'Other brain neurons'],
    },
    {
      topic: 'cell_types' as const,
      asked: ['keratinocytes'],
      nearest: ['Basal keratinocytes', 'Suprabasal keratinocytes'],
    },
    {
      topic: 'immune_cells' as const,
      asked: ['monocytes'],
      nearest: ['classical monocyte', 'intermediate monocyte', 'non-classical monocyte'],
    },
    {
      topic: 'immune_cells' as const,
      asked: ['B cells'],
      nearest: ['naive B-cell', 'memory B-cell'],
    },
    {
      topic: 'immune_cells' as const,
      asked: ['T cells'],
      nearest: [
        'naive CD4 T-cell',
        'memory CD4 T-cell',
        'naive CD8 T-cell',
        'memory CD8 T-cell',
        'T-reg',
        'gdT-cell',
        'MAIT T-cell',
      ],
    },
  ].map((hint) => ({
    ...hint,
    note: (kinds: readonly string[]) =>
      `HPA holds these cells by kind here: ${everyOne.format(kinds)}.`,
  })),
  {
    topic: 'tissues',
    asked: ['artery', 'arteries', 'aorta', 'coronary artery', 'coronary arteries', 'tibial artery'],
    nearest: ['blood vessel'],
    note: () =>
      'blood vessel is the nearest: in RNA the highest of aorta, coronary artery, and tibial artery, and in tissue_protein_ms the coronary artery alone.',
  },
  {
    topic: 'tissues',
    asked: ['uterus', 'womb'],
    nearest: ['endometrium', 'cervix'],
    note: () => 'HPA holds parts of the uterus separately: endometrium and cervix.',
  },
  {
    topic: 'tissues',
    asked: ['brain', 'whole brain'],
    nearest: ['cerebral cortex', 'cerebellum', 'hippocampal formation', 'hippocampus', 'caudate'],
    note: (regions) => `Brain regions are held separately here, such as ${regions.join(', ')}.`,
  },
  {
    topic: 'tissues',
    asked: ['intestine', 'intestines', 'gut', 'bowel'],
    nearest: ['small intestine', 'duodenum', 'jejunum', 'ileum', 'colon', 'rectum'],
    note: (parts) => `Parts of the intestine are held separately here: ${parts.join(', ')}.`,
  },
  {
    topic: 'tissues',
    asked: ['small intestine', 'small bowel'],
    nearest: ['duodenum', 'jejunum', 'ileum'],
    note: (parts) => `Of the small intestine, HPA holds ${everyOne.format(parts)} here.`,
  },
  {
    topic: 'tissues',
    asked: ['large intestine', 'large bowel'],
    nearest: ['colon', 'rectum'],
    note: (parts) => `Of the large intestine, HPA holds ${everyOne.format(parts)} here.`,
  },
  {
    topic: 'immune_cells',
    asked: ['blood', 'whole blood', 'peripheral blood', 'white blood cells', 'leukocytes'],
    nearest: ['total PBMC'],
    note: () =>
      'HPA measured sorted blood cells and total PBMC, not whole blood. immune_cell_rna holds them.',
  },
  {
    topic: 'tissues',
    asked: ['lymphoid tissue'],
    nearest: ['lymph node', 'spleen', 'tonsil', 'thymus', 'appendix'],
    note: (parts) => `Lymphoid tissues are held separately here: ${parts.join(', ')}.`,
  },
  {
    topic: 'diseases',
    asked: ['liver cancer'],
    nearest: ['Hepatocellular cancer'],
    note: () => 'Hepatocellular cancer is the one liver cancer HPA holds here.',
  },
  {
    topic: 'diseases',
    asked: ['leukemia', 'leukaemia'],
    nearest: ['Acute myeloid leukemia', 'Chronic lymphocytic leukemia'],
    note: (kinds) => `HPA holds two leukemias here: ${kinds.join(' and ')}.`,
  },
  {
    topic: 'diseases',
    asked: ['glioblastoma', 'glioblastoma multiforme', 'GBM'],
    nearest: ['Glioma'],
    note: () => 'HPA does not hold glioblastoma apart here. Glioma is the nearest, and is broader.',
  },
  {
    topic: 'diseases',
    asked: ['brain cancer', 'brain tumor', 'brain tumour'],
    nearest: ['Glioma', 'Meningioma'],
    note: (types) => `HPA names brain tumors by type here, such as ${everyOne.format(types)}.`,
  },
  {
    topic: 'diseases',
    asked: ['heart attack', 'myocardial infarction', 'acute myocardial infarction'],
    nearest: ['Acute coronary syndrome'],
    note: () =>
      'HPA does not hold heart attacks apart here. Acute coronary syndrome is the nearest, and is broader.',
  },
  {
    topic: 'diseases',
    asked: ['PDAC', 'pancreatic ductal adenocarcinoma'],
    nearest: ['Pancreatic cancer'],
    note: () =>
      'HPA does not say which pancreatic cancers it holds here. Pancreatic cancer is the nearest.',
  },
  {
    topic: 'diseases',
    asked: ['NSCLC', 'non-small cell lung cancer', 'lung adenocarcinoma', 'LUAD'],
    nearest: ['Lung cancer'],
    note: () =>
      'HPA does not split lung cancer by type here. Lung cancer is the nearest, and is broader.',
  },
  {
    topic: 'diseases',
    asked: ['scleroderma'],
    nearest: ['Systemic sclerosis'],
    note: () =>
      'HPA profiles Systemic sclerosis (systemic scleroderma), not localized scleroderma.',
  },
  {
    topic: 'diseases',
    asked: ['VTE', 'DVT', 'deep vein thrombosis', 'pulmonary embolism'],
    nearest: ['Acute venous thromboembolism', 'Previous venous thromboembolism'],
    note: (kinds) => `HPA holds venous thromboembolism by phase here: ${kinds.join(' and ')}.`,
  },
  {
    topic: 'diseases',
    asked: ['dermatomyositis', 'polymyositis'],
    nearest: ['Myositis'],
    note: () =>
      'HPA does not split myositis by subtype here. Myositis is the nearest, and is broader.',
  },
  {
    topic: 'diseases',
    asked: ['motor neuron disease', 'motor neurone disease', 'MND'],
    nearest: ['Amyotrophic Lateral Sclerosis'],
    note: () => 'Amyotrophic Lateral Sclerosis is the one motor neuron disease HPA profiled here.',
  },
  {
    topic: 'diseases',
    asked: ['colon cancer', 'rectal cancer'],
    nearest: ['Colorectal cancer'],
    note: () =>
      'HPA does not split colorectal cancer by site here. Colorectal cancer is the nearest, and is broader.',
  },
  {
    topic: 'diseases',
    asked: ['uterine cancer'],
    nearest: ['Endometrial cancer'],
    note: () => 'Endometrial cancer is the one uterine cancer HPA profiled here.',
  },
  {
    topic: 'diseases',
    asked: ['COVID-19', 'COVID'],
    nearest: ['Acute COVID', 'Pediatric long COVID'],
    note: (kinds) => `HPA holds two COVID cohorts here: ${kinds.join(' and ')}.`,
  },
  {
    topic: 'diseases',
    asked: ['coronary heart disease', 'ischemic heart disease', 'ischaemic heart disease'],
    nearest: ['Coronary artery disease'],
    note: () => 'Coronary artery disease is the nearest condition HPA profiled here.',
  },
  {
    topic: 'diseases',
    asked: ['unstable angina'],
    nearest: ['Acute coronary syndrome'],
    note: () =>
      'HPA does not hold unstable angina apart here. Acute coronary syndrome is the nearest, and is broader.',
  },
  {
    topic: 'diseases',
    asked: ['AIDS'],
    nearest: ['HIV'],
    note: () => 'HPA profiled HIV rather than AIDS specifically. HIV is the nearest.',
  },
  ...[
    {
      asked: ['melanoma', 'SKCM', 'skin cutaneous melanoma'],
      group: 'Skin cancer',
    },
    {
      asked: [
        'glioma',
        'glioblastoma',
        'glioblastoma multiforme',
        'GBM',
        'LGG',
        'lower grade glioma',
        'brain lower grade glioma',
      ],
      group: 'Brain cancer',
    },
    {
      asked: ['endometrial cancer', 'UCEC', 'uterine corpus endometrial carcinoma'],
      group: 'Uterine cancer',
    },
    {
      asked: [
        'colon cancer',
        'COAD',
        'colon adenocarcinoma',
        'rectal cancer',
        'READ',
        'rectum adenocarcinoma',
      ],
      group: 'Colorectal cancer',
    },
    {
      asked: [
        'hepatocellular carcinoma',
        'hepatocellular cancer',
        'HCC',
        'LIHC',
        'liver hepatocellular carcinoma',
      ],
      group: 'Liver cancer',
    },
    {
      asked: ['PDAC', 'PAAD', 'pancreatic ductal adenocarcinoma', 'pancreatic adenocarcinoma'],
      group: 'Pancreatic cancer',
    },
    {
      asked: [
        'NSCLC',
        'non-small cell lung cancer',
        'SCLC',
        'small cell lung cancer',
        'mesothelioma',
        'LUAD',
        'lung adenocarcinoma',
        'LUSC',
        'lung squamous cell carcinoma',
      ],
      group: 'Lung cancer',
    },
    {
      asked: [
        'RCC',
        'renal cell carcinoma',
        'ccRCC',
        'clear cell renal cell carcinoma',
        'KIRC',
        'pRCC',
        'papillary renal cell carcinoma',
        'KIRP',
        'chRCC',
        'chromophobe renal cell carcinoma',
        'KICH',
      ],
      group: 'Kidney cancer',
    },
    {
      asked: ['osteosarcoma', 'Ewing sarcoma', "Ewing's sarcoma"],
      group: 'Bone cancer',
    },
    {
      asked: [
        'AML',
        'LAML',
        'acute myeloid leukemia',
        'acute myeloid leukaemia',
        'CML',
        'chronic myeloid leukemia',
        'chronic myeloid leukaemia',
        'ALL',
        'acute lymphoblastic leukemia',
        'acute lymphoblastic leukaemia',
        'CLL',
        'chronic lymphocytic leukemia',
        'chronic lymphocytic leukaemia',
      ],
      group: 'Leukemia',
    },
    {
      asked: ['DLBCL', 'diffuse large B-cell lymphoma'],
      group: 'Lymphoma',
    },
    {
      asked: ['TNBC', 'triple-negative breast cancer'],
      group: 'Breast cancer',
    },
  ].map(({ asked, group }) => ({
    topic: 'cell_lines' as const,
    asked,
    nearest: [group],
    note: ([resolved]: readonly string[]) =>
      `HPA groups these cell lines under ${resolved}, which is broader.`,
  })),
  {
    topic: 'cancers',
    asked: ['NSCLC', 'non-small cell lung cancer'],
    nearest: ['Lung Adenocarcinoma', 'Lung Squamous Cell Carcinoma', 'lung cancer'],
    note: () =>
      'HPA names its two main types, Lung Adenocarcinoma and Lung Squamous Cell Carcinoma. Under lung cancer it holds both.',
  },
  {
    topic: 'cancers',
    asked: ['HGSOC', 'high-grade serous ovarian cancer'],
    nearest: ['Ovary Serous Cystadenocarcinoma', 'ovarian cancer'],
    note: () => 'Ovary Serous Cystadenocarcinoma is the nearest.',
  },
  {
    topic: 'locations',
    asked: ['cytoplasm', 'cytoplasmic'],
    nearest: ['Cytosol'],
    note: () => 'HPA names the parts of the cytoplasm: Cytosol, and each organelle on its own.',
  },
  {
    topic: 'locations',
    asked: ['nucleus', 'nuclear', 'nuclei'],
    nearest: ['Nucleoplasm', 'Nuclear speckles', 'Nuclear bodies', 'Nucleoli', 'Nuclear membrane'],
    note: (parts) => `HPA names the parts of the nucleus separately: ${parts.join(', ')}.`,
  },
];

/** One form for `beta cell` and `beta cells`, as names in a list are found either way. */
const foldSingular = (name: string): string => fold(name).replace(/s$/, '');

/** What to offer for a name HPA splits or pools, when the list holds the parts. */
export function findHint(
  names: NameList,
  value: string,
): { nearest: string[]; note: string } | undefined {
  const key = foldSingular(value);
  const hint = HINTS.find(
    ({ topic, asked }) => topic === names.topic && asked.some((name) => foldSingular(name) === key),
  );
  if (!hint) return;
  const nearest = hint.nearest.flatMap((name) => names.find(name)?.entry.value ?? []);
  const distinct = [...new Set(nearest)];
  return distinct.length > 0 ? { nearest: distinct, note: hint.note(distinct) } : undefined;
}
