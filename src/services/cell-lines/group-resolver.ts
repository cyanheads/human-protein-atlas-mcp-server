/**
 * @fileoverview Resolves a caller's `cancer` input against HPA's 30 cell-line groups
 * (plus narrower crosswalk, TCGA, and subtype names) and finds the group's single
 * `cell_RNA_<group>` column specifier.
 * @module services/cell-lines/group-resolver
 */

import { CANCERS, LABEL_ALIASES } from '@/services/vocabulary/cancer-crosswalk.js';
import { keepCouldMean } from '@/services/vocabulary/could-mean.js';
import { fold } from '@/services/vocabulary/fold.js';
import { withAliases } from '@/services/vocabulary/name-aliases.js';
import { createNameList, missName, unknownName } from '@/services/vocabulary/name-resolver.js';
import type {
  ColumnId,
  NameEntry,
  NameList,
  Snapshot,
  ValueColumn,
} from '@/services/vocabulary/types.js';
import { resolveTcgaStudy, TCGA_STUDIES } from './tcga-studies.js';

export interface CellLineGroup {
  /** Single `cell_RNA_<group>` search specifier covering every line in the group. */
  readonly column: ColumnId;
  /** Value columns of every cell line in this group, in snapshot order. */
  readonly columns: readonly ValueColumn[];
  /** TCGA cohort pre-selected when a narrower input names one cohort of a multi-cohort group. */
  readonly defaultCompareTo?: string;
  /** Canonical HPA group name as in the snapshot (e.g. `Head and neck cancer`). */
  readonly name: string;
  /** Caller-facing notice when a narrower cancer name resolved to a broader HPA cell-line group. */
  readonly notice?: string;
}

interface BroaderTarget {
  readonly defaultCompareTo?: string;
  readonly group: string;
}

/** Cell-line group holding each of HPA's 26 TCGA comparison cohorts. */
const TCGA_CODE_TO_GROUP: Readonly<Record<string, string>> = {
  BLCA: 'Bladder cancer',
  BRCA: 'Breast cancer',
  CESC: 'Cervical cancer',
  CHOL: 'Bile duct cancer',
  COAD: 'Colorectal cancer',
  ESCA: 'Esophageal cancer',
  GBM: 'Brain cancer',
  HNSC: 'Head and neck cancer',
  KICH: 'Kidney cancer',
  KIRC: 'Kidney cancer',
  KIRP: 'Kidney cancer',
  LAML: 'Leukemia',
  LGG: 'Brain cancer',
  LIHC: 'Liver cancer',
  LUAD: 'Lung cancer',
  LUSC: 'Lung cancer',
  OV: 'Ovarian cancer',
  PAAD: 'Pancreatic cancer',
  PRAD: 'Prostate cancer',
  READ: 'Colorectal cancer',
  SARC: 'Sarcoma',
  SKCM: 'Skin cancer',
  STAD: 'Gastric cancer',
  TGCT: 'Testis cancer',
  THCA: 'Thyroid cancer',
  UCEC: 'Uterine cancer',
};

/**
 * Cell-line group for each non-carcinoid cancer in `cancer-crosswalk.ts`.
 * `carcinoid` is intentionally absent (only 2 pulmonary carcinoid lines sit in Lung cancer).
 */
const CROSSWALK_PLAIN_TO_GROUP: Readonly<Record<string, BroaderTarget>> = {
  'breast cancer': { group: 'Breast cancer' },
  'cervical cancer': { group: 'Cervical cancer' },
  'colorectal cancer': { group: 'Colorectal cancer' },
  'endometrial cancer': { group: 'Uterine cancer', defaultCompareTo: 'UCEC' },
  glioma: { group: 'Brain cancer' },
  'head and neck cancer': { group: 'Head and neck cancer' },
  'liver cancer': { group: 'Liver cancer' },
  'lung cancer': { group: 'Lung cancer' },
  lymphoma: { group: 'Lymphoma' },
  melanoma: { group: 'Skin cancer', defaultCompareTo: 'SKCM' },
  'ovarian cancer': { group: 'Ovarian cancer' },
  'pancreatic cancer': { group: 'Pancreatic cancer' },
  'prostate cancer': { group: 'Prostate cancer' },
  'renal cancer': { group: 'Kidney cancer' },
  'skin cancer': { group: 'Skin cancer' },
  'stomach cancer': { group: 'Gastric cancer' },
  'testis cancer': { group: 'Testis cancer' },
  'thyroid cancer': { group: 'Thyroid cancer' },
  'urothelial cancer': { group: 'Bladder cancer' },
};

/** Common tumor subtypes not in `cancer-crosswalk.ts` or `tcga-studies.ts`, isolated to `hpa_find_cell_lines`. */
const SUBTYPE_MAPPINGS: readonly {
  readonly defaultCompareTo?: string;
  readonly group: string;
  readonly names: readonly string[];
}[] = [
  {
    group: 'Lung cancer',
    names: [
      'NSCLC',
      'non-small cell lung cancer',
      'SCLC',
      'small cell lung cancer',
      'mesothelioma',
    ],
  },
  { group: 'Bone cancer', names: ['osteosarcoma', 'Ewing sarcoma', "Ewing's sarcoma"] },
  {
    group: 'Leukemia',
    names: [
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
  },
  { group: 'Lymphoma', names: ['DLBCL', 'diffuse large B-cell lymphoma'] },
  { group: 'Breast cancer', names: ['TNBC', 'triple-negative breast cancer'] },
  { group: 'Liver cancer', defaultCompareTo: 'LIHC', names: ['hepatocellular cancer'] },
  {
    group: 'Ovarian cancer',
    defaultCompareTo: 'OV',
    names: ['HGSOC', 'high-grade serous ovarian cancer'],
  },
];

interface BroaderIndex {
  readonly names: NameList;
  readonly targets: ReadonlyMap<string, BroaderTarget>;
}

const BROADER_INDEX: BroaderIndex = buildBroaderIndex();

function buildBroaderIndex(): BroaderIndex {
  const entries: NameEntry[] = [];
  const targets = new Map<string, BroaderTarget>();
  const seen = new Set<string>();
  const labelAliases = new Map(LABEL_ALIASES.map(([label, list]) => [fold(label), list]));

  const register = (term: string, target: BroaderTarget, aliases?: readonly string[]) => {
    const key = fold(term);
    if (seen.has(key)) return;
    seen.add(key);
    entries.push({ value: term, ...(aliases && aliases.length > 0 && { aliases }) });
    targets.set(term, target);
  };

  // 1. All 26 TCGA cohorts (code, study name, and study aliases).
  for (const study of TCGA_STUDIES) {
    const group = TCGA_CODE_TO_GROUP[study.code];
    if (!group) continue;
    const target: BroaderTarget = { group, defaultCompareTo: study.code };
    const extraAliases = labelAliases.get(fold(study.name)) ?? [];
    const aliases = [...new Set([study.code, ...(study.aliases ?? []), ...extraAliases])];
    register(study.name, target, aliases);
  }

  // 2. Non-carcinoid cancer-crosswalk plain names, CPTAC labels, and label aliases.
  for (const entry of CANCERS) {
    const plainTarget = CROSSWALK_PLAIN_TO_GROUP[entry.plain];
    if (!plainTarget) continue;
    register(entry.plain, plainTarget, entry.aliases);

    const soleTcgaCode =
      entry.tcga.length === 1 && entry.tcga[0]
        ? resolveTcgaStudy(entry.tcga[0].label)?.code
        : undefined;
    for (const cptac of entry.cptac) {
      const code = resolveTcgaStudy(cptac.label)?.code ?? soleTcgaCode;
      const target: BroaderTarget = {
        group: plainTarget.group,
        ...(code !== undefined && { defaultCompareTo: code }),
      };
      const aliases = labelAliases.get(fold(cptac.label)) ?? [];
      for (const term of new Set([cptac.label, cptac.file, ...aliases])) {
        register(term, target);
      }
    }
  }

  // 3. Common tumor subtypes.
  for (const { defaultCompareTo, group, names } of SUBTYPE_MAPPINGS) {
    const target: BroaderTarget = {
      group,
      ...(defaultCompareTo !== undefined && { defaultCompareTo }),
    };
    const [primary, ...rest] = names;
    if (primary !== undefined) register(primary, target, rest);
  }

  return { names: createNameList('cell_lines', entries), targets };
}

interface GroupIndex {
  readonly byName: ReadonlyMap<string, CellLineGroup>;
  readonly names: NameList;
}

const groupIndexCache = new WeakMap<Snapshot, GroupIndex>();

function indexOf(snapshot: Snapshot): GroupIndex {
  const cached = groupIndexCache.get(snapshot);
  if (cached) return cached;

  const grouped = new Map<string, { column: ColumnId; columns: ValueColumn[] }>();
  for (const vc of snapshot.valueColumns.cell_line_rna) {
    if (vc.group === undefined) continue;
    let bucket = grouped.get(vc.group);
    if (!bucket) {
      bucket = { column: vc.column, columns: [] };
      grouped.set(vc.group, bucket);
    }
    bucket.columns.push(vc);
  }

  const byName = new Map<string, CellLineGroup>();
  for (const [name, { column, columns }] of grouped) {
    byName.set(name, { name, column, columns });
  }
  const names = createNameList(
    'cell_lines',
    withAliases(byName.keys()),
    `${byName.size.toLocaleString('en-US')} cell line groups`,
  );
  const built: GroupIndex = { byName, names };
  groupIndexCache.set(snapshot, built);
  return built;
}

/**
 * Matches a caller's `cancer` input to one of HPA's 30 cell-line groups.
 * Exact group names and 1:1 aliases resolve directly; narrower cancer-crosswalk,
 * TCGA, and subtype names resolve to their broader group with a notice and optional
 * default TCGA cohort.
 *
 * @throws {McpError} `unknown_name` (`topic: 'cell_lines'`) with filtered nearest group names.
 */
export function resolveCellLineGroup(snapshot: Snapshot, value: string): CellLineGroup {
  const { byName, names } = indexOf(snapshot);
  const direct = names.find(value);
  if (direct) {
    const group = byName.get(direct.entry.value);
    if (!group) throw new Error(`No cell-line group for ${direct.entry.value}.`);
    return group;
  }

  const broaderHit = BROADER_INDEX.names.find(value);
  const target = broaderHit ? BROADER_INDEX.targets.get(broaderHit.entry.value) : undefined;
  const group = target ? byName.get(target.group) : undefined;
  if (target && group) {
    return {
      ...group,
      ...(target.defaultCompareTo !== undefined && {
        defaultCompareTo: target.defaultCompareTo,
      }),
      notice: `HPA groups "${value.trim()}" under ${group.name}, which is broader; check each line's disease_subtype.`,
    };
  }

  // If the caller passed an individual cell line name, point them to its cancer group.
  const singleLine = snapshot.names.values.cell_line_rna.find(value);
  const lineGroup =
    singleLine &&
    snapshot.valueColumns.cell_line_rna.find((vc) => vc.name === singleLine.entry.value)?.group;
  const elsewhere =
    singleLine && lineGroup
      ? `"${singleLine.entry.value}" is a single cell line in ${lineGroup}. Pass "${lineGroup}" for its group, or use hpa_get_expression for one line.`
      : undefined;

  throw unknownName('cancer', keepCouldMean(missName(names, value)), elsewhere);
}
