/**
 * @fileoverview An expression answer as Markdown. Each source has one table for each
 * kind of row, with a row for each gene and name, so 50 genes read like one.
 * @module mcp-server/tools/expression/expression-text
 */

import { geneLabels, unresolvedTables } from '@/mcp-server/shared/gene-tables.js';
import { facts, heading, link, sections, table, titled } from '@/mcp-server/shared/render.js';
import type { ExpressionOutput, GeneValues, SourceBlock } from './expression-output.js';

type Label = ReturnType<typeof geneLabels>;

export function renderExpression(result: ExpressionOutput): string {
  const label = geneLabels(result.genes);
  return sections(
    ...result.sources.map((block) => renderSource(block, label)),
    titled(
      2,
      'Genes',
      table(
        [
          'Gene',
          'Description',
          'Asked as',
          'Also a synonym of',
          'Ensembl ID',
          'UniProt',
          'Secretome location',
          'Page',
        ],
        result.genes.map((gene) => [
          gene.symbol,
          gene.description,
          gene.inputs,
          gene.also_synonym_of,
          gene.ensembl_id,
          gene.uniprot,
          gene.secretome_location,
          link(gene.symbol, gene.page_url),
        ]),
      ),
    ),
    titled(
      2,
      'Focus names a source does not have',
      table(
        ['Source', 'Name', 'Use instead', 'Note'],
        result.focus_not_in_source.map(({ source, name, use_instead, note }) => [
          source,
          name,
          use_instead,
          note,
        ]),
      ),
    ),
    titled(
      2,
      'Sources that could not be read',
      table(
        ['Source', 'Reason', 'Retry after, seconds'],
        result.sources_unavailable.map(({ source, reason, retry_after }) => [
          source,
          reason,
          retry_after,
        ]),
      ),
    ),
    facts(['Deferred', result.deferred]),
    unresolvedTables(result),
    titled(
      2,
      'How to read this',
      sections(...result.caveats.map((caveat) => facts(['Caveat', caveat]))),
    ),
    facts(['Next offset', result.next_offset]),
  );
}

function renderSource(block: SourceBlock, label: Label): string {
  const { genes } = block;
  return sections(
    heading(2, block.source),
    facts(
      ['Unit', block.unit],
      ['Names in this source', block.names_total],
      ['Detection cutoff', block.detection_cutoff],
    ),
    facts(['Comparability', block.comparability]),
    geneTable(genes),
    titled(3, 'Focus', focusTable(genes, label)),
    titled(3, 'Values, highest first', valueTable(genes, label)),
    titled(3, 'Staining, strongest first', stainingTable(genes, label)),
  );
}

const geneTable = (genes: readonly GeneValues[]) =>
  table(
    [
      'Gene',
      'Ensembl ID',
      'Class',
      'Distribution',
      'Specificity score',
      'Tau',
      'Elevated in',
      'Reliability',
      'Measured in',
      'Detected in',
    ],
    genes.map((gene) => [
      gene.symbol,
      gene.ensembl_id,
      gene.class,
      gene.distribution,
      gene.specificity_score,
      gene.tau,
      gene.elevated_in,
      gene.reliability,
      gene.measured_in,
      gene.detected_in,
    ]),
  );

const focusTable = (genes: readonly GeneValues[], label: Label) =>
  table(
    [
      'Gene',
      'Name',
      'Cell type',
      'Structure',
      'Sample',
      'Measured',
      'Level',
      'Note',
      'As strong elsewhere',
      'Value',
      'Highest member',
      'Rank',
      // Below rank 1 that is the first of the list, which "next" would not say.
      'Highest other name',
      'Highest other value',
      'Fold over it',
    ],
    genes.flatMap((gene) =>
      (gene.focus ?? []).map((row) => [
        label(gene),
        row.name,
        row.cell_type,
        row.structure,
        row.sample,
        row.measured,
        row.level,
        row.note,
        row.as_strong_elsewhere,
        row.value,
        row.highest_member,
        row.rank,
        row.next_name,
        row.next_value,
        row.fold_over_next,
      ]),
    ),
  );

const valueTable = (genes: readonly GeneValues[], label: Label) =>
  table(
    ['Gene', 'Name', 'Value', 'Group'],
    genes.flatMap((gene) =>
      (gene.values ?? []).map(({ name, value, group }) => [label(gene), name, value, group]),
    ),
  );

const stainingTable = (genes: readonly GeneValues[], label: Label) =>
  table(
    ['Gene', 'Tissue', 'Cell type', 'Structure', 'Sample', 'Level', 'Note'],
    genes.flatMap((gene) =>
      (gene.staining ?? []).map((row) => [
        label(gene),
        row.tissue,
        row.cell_type,
        row.structure,
        row.sample,
        row.level,
        row.note,
      ]),
    ),
  );
