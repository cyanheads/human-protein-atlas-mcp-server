/**
 * @fileoverview Inputs and output fields the tools share. Blank text means unset
 * in every optional input, objects included, because form clients send it for
 * fields nobody touched.
 * @module mcp-server/shared/schemas
 */

import { z } from '@cyanheads/mcp-ts-core';
import type { CancerStaining } from '@/services/atlas/types.js';
import { CLASS_SOURCES, STAINING_LEVELS, VALUE_SOURCES } from '@/services/vocabulary/sources.js';
import type { GeneCandidate, GeneResolution, ResolvedGene } from '@/services/vocabulary/types.js';

const MAX_TEXT_LENGTH = 200;
/** Room for HPA's own search string. */
const MAX_QUERY_LENGTH = 1000;

// ── Reading loose input ─────────────────────────────────────────────────

const tidy = (value: unknown) => (typeof value === 'string' ? value.trim() || undefined : value);

/** `Group enriched` and `group-enriched` as `group_enriched`. */
const foldChoice = (value: unknown) => {
  const text = tidy(value);
  return typeof text === 'string' ? text.toLowerCase().replace(/[\s-]+/g, '_') : text;
};

/** Text that opens a JSON array, which clients send when they stringify a list. */
const readJsonList = (value: string): unknown[] | undefined => {
  if (!value.trimStart().startsWith('[')) return;
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : undefined;
  } catch {
    return;
  }
};

/**
 * A list with blanks and repeats dropped, so its length is checked on what is
 * left. A lone value counts as a list of one.
 *
 * @param separator Splits a lone string, for lists whose items never contain it.
 */
const tidyList = (value: unknown, tidyItem: (item: unknown) => unknown, separator?: RegExp) => {
  if (value === undefined || value === null) return;
  const items =
    typeof value === 'string'
      ? (readJsonList(value) ?? (separator ? value.split(separator) : [value]))
      : Array.isArray(value)
        ? value
        : [value];
  return [...new Set(items.map(tidyItem).filter((item) => item !== undefined))];
};

/** The object without its blank members; undefined when nothing is left. */
const tidyObject = (value: unknown) => {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return tidy(value);
  const filled = Object.entries(value).filter(([, member]) => tidy(member) !== undefined);
  return filled.length > 0 ? Object.fromEntries(filled) : undefined;
};

/** Object items are kept as they are, repeats included. */
const tidyObjectList = (value: unknown) => {
  if (value === undefined || value === null) return;
  const items = typeof value === 'string' ? (readJsonList(value) ?? tidy(value)) : value;
  if (items === undefined) return;
  return (Array.isArray(items) ? items : [items])
    .map(tidyObject)
    .filter((item) => item !== undefined);
};

// ── Inputs ──────────────────────────────────────────────────────────────

export const textInput = (description: string) =>
  z.preprocess(tidy, z.string().max(MAX_TEXT_LENGTH)).describe(description);

export const optionalText = (description: string) =>
  z.preprocess(tidy, z.string().max(MAX_TEXT_LENGTH).optional()).describe(description);

export const optionalQuery = (description: string) =>
  z.preprocess(tidy, z.string().max(MAX_QUERY_LENGTH).optional()).describe(description);

/** Up to `max` names; an empty list is unset. */
export const optionalTextList = (max: number, description: string) =>
  z
    .preprocess(
      (value) => emptyAsUnset(tidyList(value, tidy)),
      z.array(z.string().max(MAX_TEXT_LENGTH)).max(max).optional(),
    )
    .describe(description);

const emptyAsUnset = (items: unknown[] | undefined) => (items?.length ? items : undefined);

const GENE_BREAK_SEPARATOR = /[;\r\n]+/;
const COMMA_ONLY = /^[,\s]+$/;

/**
 * One rule for lone strings and array entries: split on `;` and line breaks,
 * drop blanks and comma-only blanks, and split comma-containing entries over
 * `MAX_TEXT_LENGTH` (longer than any HPA protein description). Shorter
 * comma-containing entries stay whole for `resolveGenes`, which checks whether
 * the whole text matches a comma-containing description before splitting.
 */
const tidyGeneList = (value: unknown): unknown[] | undefined => {
  if (value === undefined || value === null) return;
  const raw =
    typeof value === 'string'
      ? (readJsonList(value) ?? [value])
      : Array.isArray(value)
        ? value
        : [value];
  const expanded: unknown[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') {
      if (item !== undefined) expanded.push(item);
      continue;
    }
    for (const piece of item.split(GENE_BREAK_SEPARATOR)) {
      const trimmed = piece.trim();
      if (trimmed === '' || COMMA_ONLY.test(trimmed)) continue;
      if (trimmed.length > MAX_TEXT_LENGTH && trimmed.includes(',')) {
        for (const part of trimmed.split(',')) {
          const clean = part.trim();
          if (clean !== '') expanded.push(clean);
        }
      } else {
        expanded.push(trimmed);
      }
    }
  }
  return [...new Set(expanded)];
};

/** One to `max` genes. Semicolons and line breaks split entries here; shorter comma lists split in `resolveGenes`. */
export const geneListInput = (max: number, description: string) =>
  z
    .preprocess(tidyGeneList, z.array(z.string().max(MAX_TEXT_LENGTH)).min(1).max(max))
    .describe(description);

export const optionalGeneListInput = (max: number, description: string) =>
  z
    .preprocess(
      (value) => emptyAsUnset(tidyGeneList(value)),
      z.array(z.string().max(MAX_TEXT_LENGTH)).max(max).optional(),
    )
    .describe(description);

type Choices = readonly [string, ...string[]];

export const choice = <const T extends Choices>(
  values: T,
  fallback: NoInfer<T[number]>,
  description: string,
) => z.preprocess(foldChoice, z.enum(values).default(fallback)).describe(description);

export const requiredChoice = <const T extends Choices>(values: T, description: string) =>
  z.preprocess(foldChoice, z.enum(values)).describe(description);

export const optionalChoice = <const T extends Choices>(values: T, description: string) =>
  z.preprocess(foldChoice, z.enum(values).optional()).describe(description);

/** Any number of choices; an empty list is unset. */
export const optionalChoiceList = <const T extends Choices>(values: T, description: string) =>
  z
    .preprocess(
      (value) => emptyAsUnset(tidyList(value, foldChoice, /,/)),
      z.array(z.enum(values)).optional(),
    )
    .describe(description);

/** A switch that is off unless turned on. */
export const offByDefault = (description: string) =>
  z
    .preprocess((value) => {
      const text = foldChoice(value);
      return text === 'true' ? true : text === 'false' ? false : text;
    }, z.boolean('Must be true or false.').default(false))
    .describe(description);

/** An optional strict object: blank members are unset, and with none left so is the object. */
export const optionalObject = <T extends z.ZodRawShape>(shape: T, description: string) =>
  z.preprocess(tidyObject, z.strictObject(shape).optional()).describe(description);

export const optionalObjectList = <T extends z.ZodRawShape>(
  shape: T,
  max: number,
  description: string,
) =>
  z
    .preprocess(
      (value) => emptyAsUnset(tidyObjectList(value)),
      z.array(z.strictObject(shape)).max(max).optional(),
    )
    .describe(description);

// ── Output ──────────────────────────────────────────────────────────────

export const valueSourceField = z.enum(VALUE_SOURCES).describe('Where the values come from.');
export const classSourceField = z
  .enum(CLASS_SOURCES)
  .describe('Where the class is from. It compares the gene over the names of this source alone.');
export const stainingLevelField = z.enum(STAINING_LEVELS);

/** Fields that name a gene, spread into every row about one. */
export const geneIdentityFields = {
  symbol: z.string().describe('Gene symbol.'),
  ensembl_id: z.string().describe('Ensembl gene ID.'),
  uniprot: z.array(z.string()).describe('UniProt accessions. Empty when HPA links none.'),
  description: z.string().describe('Full name of the gene or its protein.'),
  inputs: z.array(z.string()).optional().describe('The requested names that led to this gene.'),
  also_synonym_of: z
    .array(z.string())
    .optional()
    .describe(
      'Other genes that go by the symbol asked for, as a synonym. If description is not what was meant, pass one of these.',
    ),
};

export interface GeneIdentity {
  also_synonym_of?: string[];
  description: string;
  ensembl_id: string;
  inputs?: string[];
  symbol: string;
  uniprot: string[];
}

export const geneIdentity = ({ alsoSynonymOf, gene, inputs }: ResolvedGene): GeneIdentity => ({
  symbol: gene.symbol,
  ensembl_id: gene.ensemblId,
  uniprot: [...gene.uniprot],
  description: gene.description,
  ...(inputs.length > 0 && { inputs: [...inputs] }),
  ...(alsoSynonymOf && { also_synonym_of: [...alsoSynonymOf] }),
});

/** What didn't resolve to one gene, on every tool that takes a gene list. */
export const unresolvedFields = {
  candidates: z
    .array(
      z
        .object({
          input: z.string().describe('The requested name.'),
          matched_by: z
            .enum(['symbol', 'synonym', 'uniprot', 'description'])
            .describe('What the name matched.'),
          matches: z
            .array(
              z
                .object({
                  symbol: z.string().describe('Gene symbol.'),
                  ensembl_id: z.string().describe('Pass this to choose the gene.'),
                  uniprot: z
                    .array(z.string())
                    .describe('UniProt accessions. Empty when HPA links none.'),
                  description: z.string().describe('Gene description.'),
                })
                .describe('One gene the name fits.'),
            )
            .describe('Every gene the name fits.'),
        })
        .describe('One name that fits several genes.'),
    )
    .describe('Requested names that fit several genes. None was chosen.'),
  not_found: z
    .array(
      z
        .object({
          input: z.string().describe('The requested name.'),
          nearest: z.array(z.string()).describe('Up to three similar symbols.'),
        })
        .describe('One name without a gene.'),
    )
    .describe(
      'Requested names HPA lists no protein-coding gene under, or that fit too many genes to list. The notice says which.',
    ),
};

export interface UnresolvedGenes {
  candidates: {
    input: string;
    matched_by: GeneCandidate['matchedBy'];
    matches: { description: string; ensembl_id: string; symbol: string; uniprot: string[] }[];
  }[];
  not_found: { input: string; nearest: string[] }[];
}

export const unresolvedGenes = ({
  candidates,
  notFound,
}: Pick<GeneResolution, 'candidates' | 'notFound'>): UnresolvedGenes => ({
  candidates: candidates.map(({ input, matchedBy, matches }) => ({
    input,
    matched_by: matchedBy,
    matches: matches.map(({ symbol, ensemblId, uniprot, description }) => ({
      symbol,
      ensembl_id: ensemblId,
      uniprot: [...uniprot],
      description,
    })),
  })),
  not_found: notFound.map(({ input, nearest }) => ({ input, nearest: [...nearest] })),
});

/** Patients of one cancer at each staining level, on every tool that counts them. */
export const patientCountFields = {
  high: z.number().describe('Patients with high staining.'),
  medium: z.number().describe('Patients with medium staining.'),
  low: z.number().describe('Patients with low staining.'),
  not_detected: z.number().describe('Patients without staining.'),
  patients: z.number().describe('Patients in all.'),
};

export const patientCounts = ({ high, low, medium, notDetected }: CancerStaining) => ({
  high,
  medium,
  low,
  not_detected: notDetected,
  patients: high + medium + low + notDetected,
});

export const pageUrlField = z.string().describe("The gene's page in this HPA release, to cite.");
export const nextOffsetField = z
  .number()
  .optional()
  .describe('Offset of the next page. Absent on the last one.');
