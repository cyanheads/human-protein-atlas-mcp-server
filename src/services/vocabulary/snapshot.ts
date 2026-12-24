/**
 * @fileoverview The release snapshot: put together from its facts, and as the JSON
 * it is stored in. Everything that follows from the facts is derived again on
 * reading, so a stored snapshot can't disagree with the tables in this code.
 * @module services/vocabulary/snapshot
 */

import { setImmediate as nextTurn } from 'node:timers/promises';
import { z } from '@cyanheads/mcp-ts-core';
import { checkFilterValues } from './filter-values.js';
import { ReleaseIdSchema } from './release-id.js';
import { buildNames, listedNames } from './snapshot-names.js';
import { CLASS_FIELDS } from './sources.js';
import type {
  ColumnId,
  GeneEntry,
  KeywordType,
  MultiplexTissue,
  ReleaseId,
  SearchField,
  Snapshot,
} from './types.js';
import { readValueColumns } from './value-columns.js';

/** What a snapshot is made of: only what HPA published. */
export interface SnapshotFacts {
  readonly columns: ReadonlyMap<ColumnId, readonly string[]>;
  readonly dependentOptionsRelease: ReleaseId;
  readonly fields: ReadonlyMap<string, SearchField>;
  readonly genes: ReadonlyMap<string, GeneEntry>;
  readonly keywords: Readonly<Record<KeywordType, readonly string[]>>;
  readonly multiplex: {
    readonly release: ReleaseId;
    readonly tissues: readonly MultiplexTissue[];
  };
  readonly release: ReleaseId;
}

/**
 * Derives the value columns and the name lists.
 *
 * @throws {Error} when the release lacks a value the filters send.
 */
export function assembleSnapshot(facts: SnapshotFacts, origin: Snapshot['origin']): Snapshot {
  const { columns, dependentOptionsRelease, fields, genes, keywords, multiplex, release } = facts;
  checkFilterValues(fields);
  const valueColumns = readValueColumns(
    columns,
    listedNames(fields, CLASS_FIELDS.cell_line_rna.field),
  );
  return {
    release,
    origin,
    genes,
    columns,
    valueColumns,
    fields,
    names: buildNames({ fields, keywords, multiplexTissues: multiplex.tissues, valueColumns }),
    multiplexTissues: multiplex.tissues,
    multiplexRelease: multiplex.release,
    dependentOptionsRelease,
  };
}

// ── Stored form ─────────────────────────────────────────────────────────

/** Raised when the stored form changes, so that a file written by another version is ignored. */
const FORMAT = 2;

const texts = z.array(z.string());

const DependentSlotSchema = z.object({
  parents: z.array(z.number().int().nonnegative()).min(1),
  byParent: z.array(z.tuple([z.string(), texts])),
});

const SnapshotFileSchema = z.object({
  format: z.literal(FORMAT),
  release: ReleaseIdSchema,
  multiplex: z.object({
    release: ReleaseIdSchema,
    tissues: z.array(z.object({ panel: z.string(), tissue: z.string(), cellTypes: texts })),
  }),
  dependentOptionsRelease: ReleaseIdSchema,
  fields: z.array(
    z.object({
      name: z.string(),
      slots: z.array(
        z.object({
          label: z.string(),
          multiple: z.boolean(),
          values: texts.exactOptional(),
          dependent: DependentSlotSchema.exactOptional(),
          fromBundled: z.literal(true).exactOptional(),
        }),
      ),
    }),
  ),
  keywords: z.object({ disease: texts, biological_process: texts, molecular_function: texts }),
  columns: z.array(z.tuple([z.string(), texts])),
  /** Ensembl ID, symbol, synonyms, UniProt accessions, description, antibodies. */
  genes: z.array(z.tuple([z.string(), z.string(), texts, texts, z.string(), texts])),
});
type SnapshotFile = z.input<typeof SnapshotFileSchema>;

/** The same snapshot gives the same text. */
export function encodeSnapshot(snapshot: Snapshot): string {
  const {
    release,
    columns,
    dependentOptionsRelease,
    fields,
    genes,
    names,
    multiplexRelease,
    multiplexTissues,
  } = snapshot;
  const valuesOf = (type: KeywordType) => names.keywords[type].entries.map(({ value }) => value);
  return JSON.stringify({
    format: FORMAT,
    release: { version: release.version, date: release.date },
    multiplex: {
      release: { version: multiplexRelease.version, date: multiplexRelease.date },
      tissues: multiplexTissues.map(({ panel, tissue, cellTypes }) => ({
        panel,
        tissue,
        cellTypes: [...cellTypes],
      })),
    },
    dependentOptionsRelease: {
      version: dependentOptionsRelease.version,
      date: dependentOptionsRelease.date,
    },
    fields: Array.from(fields.values(), ({ name, slots }) => ({
      name,
      slots: slots.map(({ dependent, fromBundled, label, multiple, values }) => ({
        label,
        multiple,
        ...(values && { values: [...values] }),
        ...(dependent && {
          dependent: {
            parents: [...dependent.parents],
            byParent: Array.from(dependent.byParent, ([parent, list]) => [parent, [...list]]),
          },
        }),
        ...(fromBundled && { fromBundled: true as const }),
      })),
    })),
    keywords: {
      disease: valuesOf('disease'),
      biological_process: valuesOf('biological_process'),
      molecular_function: valuesOf('molecular_function'),
    },
    columns: Array.from(columns, ([id, headers]) => [id, [...headers]]),
    genes: Array.from(genes.values(), (gene) => [
      gene.ensemblId,
      gene.symbol,
      [...gene.synonyms],
      [...gene.uniprot],
      gene.description,
      [...gene.antibodies],
    ]),
  } satisfies SnapshotFile);
}

/**
 * Reads the stored form, letting other work run between the steps.
 *
 * @throws {Error} for text that isn't a snapshot of this format, or one whose
 *   release lacks a value the filters send.
 */
export async function decodeSnapshot(json: string, origin: Snapshot['origin']): Promise<Snapshot> {
  const parsed: unknown = JSON.parse(json);
  await nextTurn();
  const { data: file } = SnapshotFileSchema.safeParse(parsed);
  // Without the parser's own report, which has a line for each of 20,000 genes.
  if (!file) throw new Error('The text is not a snapshot in the form this version stores.');
  await nextTurn();
  const genes = new Map(
    file.genes.map(([ensemblId, symbol, synonyms, uniprot, description, antibodies]) => [
      ensemblId,
      { ensemblId, symbol, synonyms, uniprot, description, antibodies },
    ]),
  );
  await nextTurn();
  return assembleSnapshot(
    {
      release: file.release,
      multiplex: file.multiplex,
      dependentOptionsRelease: file.dependentOptionsRelease,
      fields: new Map(
        file.fields.map(({ name, slots }) => [
          name,
          {
            name,
            slots: slots.map(({ dependent, fromBundled, label, multiple, values }) => ({
              label,
              multiple,
              ...(values && { values }),
              ...(dependent && {
                dependent: {
                  parents: dependent.parents,
                  byParent: new Map(dependent.byParent),
                },
              }),
              ...(fromBundled && { fromBundled }),
            })),
          },
        ]),
      ),
      keywords: file.keywords,
      columns: new Map(file.columns),
      genes,
    },
    origin,
  );
}
