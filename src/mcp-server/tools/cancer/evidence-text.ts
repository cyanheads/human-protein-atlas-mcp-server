/**
 * @fileoverview Cancer evidence as Markdown. Each kind has one table with a row for
 * each gene and cancer, so 20 genes in one cancer read side by side.
 * @module mcp-server/tools/cancer/evidence-text
 */

import { geneLabels, unresolvedTables } from '@/mcp-server/shared/gene-tables.js';
import { facts, heading, link, sections, table, titled } from '@/mcp-server/shared/render.js';
import type { EvidenceOutput, GeneEvidence } from './evidence-output.js';

type Label = ReturnType<typeof geneLabels>;

export function renderEvidence(result: EvidenceOutput): string {
  const { genes, methods } = result;
  const label = geneLabels(genes);
  return sections(
    block('Survival', methods.survival, survivalTables(genes, label)),
    block(
      'Protein in tumor against normal tissue',
      methods.tumor_vs_normal,
      changeTables(genes, label),
    ),
    block('Antibody staining of tumors', methods.staining, stainingTables(genes, label)),
    block('RNA specificity among cancers', methods.rna, rnaTables(genes, label)),
    titled(
      2,
      'Genes',
      table(
        ['Gene', 'Description', 'Asked as', 'Also a synonym of', 'Ensembl ID', 'UniProt', 'Page'],
        genes.map((gene) => [
          gene.symbol,
          gene.description,
          gene.inputs,
          gene.also_synonym_of,
          gene.ensembl_id,
          gene.uniprot,
          link(gene.symbol, gene.page_url),
        ]),
      ),
    ),
    titled(
      2,
      'Evidence that does not cover this cancer',
      table(
        ['Cancer', 'Evidence'],
        result.not_covered.map(({ cancer, evidence }) => [cancer, evidence]),
      ),
    ),
    titled(
      2,
      'Evidence that could not be read',
      table(
        ['Evidence', 'Reason', 'Retry after, seconds'],
        result.evidence_unavailable.map(({ evidence, reason, retry_after }) => [
          evidence,
          reason,
          retry_after,
        ]),
      ),
    ),
    unresolvedTables(result),
  );
}

/** Undefined for a kind that wasn't read, which has no method either. */
const block = (title: string, method: string | undefined, tables: string): string | undefined =>
  method === undefined ? undefined : sections(heading(2, title), facts(['Method', method]), tables);

const survivalTables = (genes: readonly GeneEvidence[], label: Label): string =>
  sections(
    table(
      [
        'Gene',
        'Cancer',
        'Cohort',
        'Verdict',
        'Direction',
        'Strength',
        'Log-rank p',
        'p as published',
      ],
      genes.flatMap((gene) =>
        (gene.survival?.results ?? []).map((result) => [
          label(gene),
          result.cancer,
          result.cohort,
          result.verdict,
          result.direction,
          result.strength,
          result.log_rank_p,
          result.log_rank_p_text,
        ]),
      ),
    ),
    titled(
      3,
      'Not tested for survival',
      table(
        ['Gene', 'Cohort', 'Cancers'],
        genes.flatMap((gene) =>
          Array.from(
            Map.groupBy(gene.survival?.not_tested ?? [], ({ cohort }) => cohort),
            ([cohort, untested]) => [label(gene), cohort, untested.map(({ cancer }) => cancer)],
          ),
        ),
      ),
    ),
  );

const changeTables = (genes: readonly GeneEvidence[], label: Label): string =>
  sections(
    table(
      ['Gene', 'Cancer', 'log2 fold change', 'Adjusted p', 'p as published'],
      genes.flatMap((gene) =>
        (gene.tumor_vs_normal?.results ?? []).map((change) => [
          label(gene),
          change.cancer,
          change.log2_fold_change,
          change.adjusted_p,
          change.adjusted_p_text,
        ]),
      ),
    ),
    titled(
      3,
      'Not measured in',
      table(
        ['Gene', 'Cancers'],
        genes.flatMap((gene) =>
          gene.tumor_vs_normal && gene.tumor_vs_normal.not_measured.length > 0
            ? [[label(gene), gene.tumor_vs_normal.not_measured]]
            : [],
        ),
      ),
    ),
  );

type StainingRows = Pick<
  NonNullable<GeneEvidence['staining']>,
  'antibody_id' | 'reliability' | 'results'
>;

const stainingTables = (genes: readonly GeneEvidence[], label: Label): string => {
  const genesWhere = (assessed: boolean) =>
    genes.filter((gene) => gene.staining?.assessed === assessed).map(label);
  const patientsTable = (rowsOf: (gene: GeneEvidence) => readonly (StainingRows | undefined)[]) =>
    table(
      [
        'Gene',
        'Antibody',
        'Reliability',
        'Cancer',
        'High',
        'Medium',
        'Low',
        'Not detected',
        'Patients',
      ],
      genes.flatMap((gene) =>
        rowsOf(gene).flatMap((staining) =>
          (staining?.results ?? []).map((result) => [
            label(gene),
            staining?.antibody_id,
            staining?.reliability,
            result.cancer,
            result.high,
            result.medium,
            result.low,
            result.not_detected,
            result.patients,
          ]),
        ),
      ),
    );
  return sections(
    facts(['Assessed', genesWhere(true)], ['Not assessed', genesWhere(false)]),
    patientsTable((gene) => [gene.staining]),
    titled(
      3,
      'The same cancers with other antibodies',
      patientsTable((gene) => gene.staining?.other_antibodies ?? []),
    ),
  );
};

const rnaTables = (genes: readonly GeneEvidence[], label: Label): string =>
  sections(
    table(
      ['Gene', 'Class', 'Distribution', 'Specificity score'],
      genes.flatMap((gene) =>
        gene.rna ? [[label(gene), gene.rna.class, gene.rna.distribution, gene.rna.score]] : [],
      ),
    ),
    titled(
      3,
      'Every cancer with elevated RNA, highest first',
      table(
        ['Gene', 'Cancer', 'Value', 'Unit'],
        genes.flatMap((gene) =>
          (gene.rna?.elevated ?? []).map(({ cancer, value, unit }) => [
            label(gene),
            cancer,
            value,
            unit,
          ]),
        ),
      ),
    ),
  );
