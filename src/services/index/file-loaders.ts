/**
 * @fileoverview The nine data files: the columns each must have, how many rows
 * to expect, the tables its rows go to, and how a row is read.
 * @module services/index/file-loaders
 */

import type { SqliteHandle } from '@cyanheads/mcp-ts-core/mirror';
import { fold } from '@/services/vocabulary/fold.js';
import { FileRefused } from './file-refused.js';
import {
  DISEASE_CONTROLS,
  type DiseaseControl,
  type DiseaseEntry,
  type IndexFile,
  PLASMA_PLATFORMS,
  type PlasmaPlatform,
} from './types.js';

/** The current row's text under one column. */
export type Cell = () => string;

/** Takes the rows of one file. */
export interface RowWriter {
  /** Writes what is still held, and returns what the file's reader needs beside the tables, for `meta`. */
  end(): { names?: readonly string[]; diseases?: readonly DiseaseEntry[] };
  /** Writes the current row, read through the cells. */
  row(): void;
}

export interface FileLoader {
  /** Headers the file must have, in any order. One it no longer has was renamed or removed. */
  readonly columns: readonly string[];
  /** Fewer rows than this mean that part of the data is missing. */
  readonly minimumRows: number;
  /** Creates the tables. Indexes come first too: built after loading, they hold the event loop longer. */
  readonly schema: string;
  start(db: SqliteHandle, cell: (column: string) => Cell): RowWriter;
}

/** Half of what release 26.0 has, so that a smaller release still loads. */
const halfOf = (rows: number) => Math.floor(rows / 2);

// ── Reading a cell ──────────────────────────────────────────────────────

/**
 * A number, or undefined for a blank cell: blank is not measured, never zero.
 *
 * @throws {FileRefused} for text that isn't a number.
 */
function readNumber(text: string): number | undefined {
  // Number('') is 0.
  if (text.trim() === '') return;
  const value = Number(text);
  if (!Number.isFinite(value)) throw new FileRefused('A cell that should hold a number does not.');
  return value;
}

// ── Files with one row per gene and name ────────────────────────────────

/** Rows arrive grouped by gene, so a gene is one JSON object of its values by name. */
const GENE_VALUES_SCHEMA =
  'CREATE TABLE gene_values (ensembl_id TEXT PRIMARY KEY, data TEXT NOT NULL) WITHOUT ROWID;';

/** @param readValue What to keep of the current row, or undefined to leave it out. */
function writeByGene(
  db: SqliteHandle,
  gene: Cell,
  name: Cell,
  readValue: () => unknown,
): RowWriter {
  const insert = db.prepare('INSERT INTO gene_values VALUES (?, ?)');
  const names = new Set<string>();
  let current: string | undefined;
  let values: Record<string, unknown> = Object.create(null);

  const flush = () => {
    if (current !== undefined) insert.run(current, JSON.stringify(values));
  };
  return {
    row() {
      const id = gene();
      if (id !== current) {
        flush();
        current = id;
        values = Object.create(null);
      }
      const key = name();
      if (key in values) throw new FileRefused('A gene has two rows for one name.');
      names.add(key);
      // Undefined isn't written to the JSON, and still marks the name as read.
      values[key] = readValue();
    },
    end() {
      flush();
      return { names: [...names].sort() };
    },
  };
}

const tissueValues = (
  columns: readonly [unscaled: string, scaled: string, normalized: string],
  rows: number,
): FileLoader => ({
  columns: ['Gene', 'Gene name', 'Tissue', ...columns],
  minimumRows: halfOf(rows),
  schema: GENE_VALUES_SCHEMA,
  start(db, cell) {
    const value = cell(columns[2]);
    return writeByGene(db, cell('Gene'), cell('Tissue'), () => readNumber(value()));
  },
});

/** Patients with high, medium, low, and no staining, as `cancer_data` stores them. */
export type StainingCounts = readonly [
  high: number,
  medium: number,
  low: number,
  notDetected: number,
];

const tumorStaining: FileLoader = {
  columns: ['Gene', 'Gene name', 'Cancer', 'High', 'Medium', 'Low', 'Not detected'],
  minimumRows: halfOf(265_538),
  schema: GENE_VALUES_SCHEMA,
  start(db, cell) {
    const levels = ['High', 'Medium', 'Low', 'Not detected'].map(cell);
    return writeByGene(db, cell('Gene'), cell('Cancer'), () => {
      const counts = levels.map((level) => readNumber(level()));
      return counts.includes(undefined) ? undefined : counts;
    });
  },
};

/** The adjusted p as published, and the log2 fold change, as `cancer_cptac` stores them. */
export type TumorChange = readonly [adjustedPText: string, log2FoldChange: number];

const tumorAgainstNormal: FileLoader = {
  columns: ['Cancer', 'Gene', 'Gene name', 'pval_adj', 'logFC'],
  minimumRows: halfOf(109_388),
  schema: GENE_VALUES_SCHEMA,
  start(db, cell) {
    const [adjustedP, foldChange] = [cell('pval_adj'), cell('logFC')];
    return writeByGene(db, cell('Gene'), cell('Cancer'), () => {
      const change = readNumber(foldChange());
      if (change === undefined || readNumber(adjustedP()) === undefined) return;
      return [adjustedP(), change] satisfies TumorChange;
    });
  },
};

// ── Protein partners ────────────────────────────────────────────────────

/** Every pair is listed in both directions. */
const partners: FileLoader = {
  columns: ['ensembl_gene_id_1', 'ensembl_gene_id_2', 'datasets'],
  minimumRows: halfOf(42_916),
  schema: 'CREATE TABLE pair (a TEXT, b TEXT, datasets TEXT, PRIMARY KEY (a, b)) WITHOUT ROWID;',
  start(db, cell) {
    const [a, b, datasets] = [
      cell('ensembl_gene_id_1'),
      cell('ensembl_gene_id_2'),
      cell('datasets'),
    ];
    const insert = db.prepare('INSERT INTO pair VALUES (?, ?, ?)');
    return {
      row: () => void insert.run(a(), b(), datasets()),
      end: () => ({}),
    };
  },
};

// ── Plasma disease profiles ─────────────────────────────────────────────

/** Comparison groups as the file names them. */
const CONTROLS = new Map<string, DiseaseControl>([
  ['Healthy', 'healthy'],
  ['Class', 'class'],
  ['All other diseases', 'all_other'],
]);

/** Controls and platforms are stored as their place in these tuples. */
export const controlNumber = (control: DiseaseControl): number => DISEASE_CONTROLS.indexOf(control);
export const platformNumber = (platform: PlasmaPlatform): number =>
  PLASMA_PLATFORMS.indexOf(platform);

function platformOf(assayId: string): PlasmaPlatform {
  if (assayId.startsWith('OID')) return 'olink';
  if (assayId.startsWith('seq.')) return 'somascan';
  throw new FileRefused('A plasma assay is neither an Olink nor a SomaScan one.');
}

interface StoredDisease {
  readonly class: string;
  readonly id: number;
  /** Platforms with a value, by comparison group. */
  readonly measured: Readonly<Record<DiseaseControl, Set<PlasmaPlatform>>>;
}

const plasmaChanges: FileLoader = {
  columns: [
    'Gene',
    'ENSG ID',
    'Binder',
    'Disease',
    'Class',
    'Control',
    'logFC',
    'p-value adjusted',
    'Seeds',
    'Mean importance',
  ],
  minimumRows: halfOf(676_059),
  // An `assay` row is one assay and gene: one assay can name two genes.
  schema: `
    CREATE TABLE disease (id INTEGER PRIMARY KEY, name TEXT, class TEXT);
    CREATE TABLE assay (id INTEGER PRIMARY KEY, ensembl_id TEXT, binder TEXT, platform INTEGER);
    CREATE TABLE change (disease INTEGER, control INTEGER, assay INTEGER, log2fc REAL, p REAL, p_text TEXT, seeds INTEGER, importance REAL);
    CREATE INDEX change_disease ON change (disease, control, p);
    CREATE INDEX change_assay ON change (assay, control);
    CREATE INDEX assay_gene ON assay (ensembl_id);`,
  start(db, cell) {
    const [gene, binder, disease, diseaseClass, control] = [
      cell('ENSG ID'),
      cell('Binder'),
      cell('Disease'),
      cell('Class'),
      cell('Control'),
    ];
    const [foldChange, adjustedP, seeds, importance] = [
      cell('logFC'),
      cell('p-value adjusted'),
      cell('Seeds'),
      cell('Mean importance'),
    ];
    const insertDisease = db.prepare('INSERT INTO disease VALUES (?, ?, ?)');
    const insertAssay = db.prepare('INSERT INTO assay VALUES (?, ?, ?, ?)');
    const insertChange = db.prepare('INSERT INTO change VALUES (?, ?, ?, ?, ?, ?, ?, ?)');

    const assays = new Map<string, { id: number; platform: PlasmaPlatform }>();
    const diseases = new Map<string, StoredDisease>();

    const readAssay = () => {
      const key = `${binder()} ${gene()}`;
      let assay = assays.get(key);
      if (!assay) {
        assay = { id: assays.size, platform: platformOf(binder()) };
        assays.set(key, assay);
        insertAssay.run(assay.id, gene(), binder(), platformNumber(assay.platform));
      }
      return assay;
    };
    const readDisease = () => {
      let entry = diseases.get(disease());
      if (!entry) {
        entry = {
          id: diseases.size,
          class: diseaseClass(),
          measured: { healthy: new Set(), class: new Set(), all_other: new Set() },
        };
        diseases.set(disease(), entry);
        insertDisease.run(entry.id, disease(), entry.class);
      }
      return entry;
    };

    return {
      row() {
        const group = CONTROLS.get(control());
        if (!group) throw new FileRefused('A plasma row has an unknown comparison group.');
        const change = readNumber(foldChange());
        const p = readNumber(adjustedP());
        const assay = readAssay();
        const { id, measured } = readDisease();
        if (change === undefined || p === undefined) return;
        measured[group].add(assay.platform);
        insertChange.run(
          id,
          controlNumber(group),
          assay.id,
          change,
          p,
          adjustedP(),
          readNumber(seeds()) ?? null,
          readNumber(importance()) ?? null,
        );
      },
      end: () => ({
        diseases: [...diseases]
          .map(([name, entry]) => ({
            name,
            class: entry.class,
            comparisons: DISEASE_CONTROLS.flatMap((group) =>
              PLASMA_PLATFORMS.filter((platform) => entry.measured[group].has(platform)).map(
                (platform) => ({ control: group, platform }),
              ),
            ),
          }))
          .sort((one, other) => one.name.localeCompare(other.name, 'en')),
      }),
    };
  },
};

// ── Cell lines and TCGA tumor comparisons ───────────────────────────────

/** `rna_cell_lines.tsv` capitalizes `Head and Neck cancer`, while the snapshot uses `Head and neck cancer`. */
const normalizePrimaryDisease = (disease: string): string =>
  disease === 'Head and Neck cancer' ? 'Head and neck cancer' : disease;

/** Raw HPA text, or null when blank: missing metadata is never defaulted. */
const optionalText = (text: string): string | null => (text.trim() === '' ? null : text);

const cellLines: FileLoader = {
  columns: [
    'Cell line',
    'Cancer cell line',
    'Primary disease',
    'Disease subtype',
    'Primary/Metastasis',
    'Patient',
    'Sample collection site',
    'Cellosaurus ID',
  ],
  minimumRows: halfOf(1_206),
  schema: `
    CREATE TABLE cell_line (
      cell_line TEXT PRIMARY KEY,
      cancer_cell_line INTEGER NOT NULL,
      primary_disease TEXT NOT NULL,
      disease_key TEXT NOT NULL,
      disease_subtype TEXT,
      primary_or_metastasis TEXT,
      patient TEXT,
      sample_collection_site TEXT,
      cellosaurus_id TEXT
    ) WITHOUT ROWID;
    CREATE INDEX cell_line_disease ON cell_line (disease_key);`,
  start(db, cell) {
    const [line, flag, disease, subtype, origin, patient, site, cellosaurus] = [
      cell('Cell line'),
      cell('Cancer cell line'),
      cell('Primary disease'),
      cell('Disease subtype'),
      cell('Primary/Metastasis'),
      cell('Patient'),
      cell('Sample collection site'),
      cell('Cellosaurus ID'),
    ];
    const insert = db.prepare('INSERT INTO cell_line VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
    const diseases = new Set<string>();
    return {
      row() {
        const name = line();
        if (name.trim() === '') throw new FileRefused('A cell line row has no cell line name.');
        const isCancer = flag();
        if (isCancer !== 'Yes' && isCancer !== 'No') {
          throw new FileRefused('A cell line row has an unexpected Cancer cell line value.');
        }
        const rawDisease = disease();
        if (rawDisease.trim() === '') {
          throw new FileRefused('A cell line row has no Primary disease.');
        }
        const normalized = normalizePrimaryDisease(rawDisease);
        diseases.add(normalized);
        insert.run(
          name,
          isCancer === 'Yes' ? 1 : 0,
          normalized,
          fold(normalized),
          optionalText(subtype()),
          optionalText(origin()),
          optionalText(patient()),
          optionalText(site()),
          optionalText(cellosaurus()),
        );
      },
      end: () => ({ names: [...diseases].sort((a, b) => a.localeCompare(b, 'en')) }),
    };
  },
};

const cellLineTcgaComparisons: FileLoader = {
  columns: [
    'TCGA cancer',
    'Cell line',
    'Rank',
    'Normalized enrichment score',
    'Spearman correlation',
  ],
  minimumRows: halfOf(1_413),
  schema: `
    CREATE TABLE tcga_comparison (
      cell_line TEXT NOT NULL,
      tcga_code TEXT NOT NULL,
      rank INTEGER NOT NULL,
      enrichment_score REAL NOT NULL,
      correlation REAL NOT NULL,
      PRIMARY KEY (cell_line, tcga_code)
    ) WITHOUT ROWID;`,
  start(db, cell) {
    const [tcgaCode, line, rank, enrichment, correlation] = [
      cell('TCGA cancer'),
      cell('Cell line'),
      cell('Rank'),
      cell('Normalized enrichment score'),
      cell('Spearman correlation'),
    ];
    const insert = db.prepare('INSERT INTO tcga_comparison VALUES (?, ?, ?, ?, ?)');
    return {
      row() {
        const code = tcgaCode();
        const name = line();
        if (code.trim() === '' || name.trim() === '') {
          throw new FileRefused('A TCGA comparison row is missing TCGA cancer or Cell line.');
        }
        const rankValue = readNumber(rank());
        if (rankValue === undefined || !Number.isInteger(rankValue) || rankValue < 1) {
          throw new FileRefused('A TCGA comparison row has an invalid Rank.');
        }
        const enrichmentValue = readNumber(enrichment());
        const correlationValue = readNumber(correlation());
        if (enrichmentValue === undefined || correlationValue === undefined) {
          throw new FileRefused(
            'A TCGA comparison row is missing enrichment score or correlation.',
          );
        }
        insert.run(name, code, rankValue, enrichmentValue, correlationValue);
      },
      end: () => ({}),
    };
  },
};

// ── All files ───────────────────────────────────────────────────────────

const NTPM = ['TPM', 'pTPM', 'nTPM'] as const;

export const FILE_LOADERS: Readonly<Record<IndexFile, FileLoader>> = {
  rna_tissue_hpa: tissueValues(NTPM, 806_480),
  rna_tissue_gtex: tissueValues(NTPM, 559_217),
  rna_tissue_fantom: tissueValues(
    ['Tags per million', 'Scaled tags per million', 'Normalized tags per million'],
    841_432,
  ),
  cancer_data: tumorStaining,
  cancer_cptac: tumorAgainstNormal,
  interaction_consensus: partners,
  blood_pea_disease_de: plasmaChanges,
  rna_cell_lines: cellLines,
  rna_cell_line_tcga_comparison: cellLineTcgaComparisons,
};
