/**
 * @fileoverview Markdown renderer for `hpa_find_cell_lines`, mirroring every field
 * of `structuredContent`.
 * @module mcp-server/tools/cell-lines/cell-lines-text
 */

import { unresolvedTables } from '@/mcp-server/shared/gene-tables.js';
import { facts, link, sections, table, titled } from '@/mcp-server/shared/render.js';
import type { CellLinesOutput } from './cell-lines-output.js';

export const renderCellLines = (result: CellLinesOutput): string =>
  sections(
    facts(
      ['Cancer group', result.cancer],
      ['Compared to', result.compared_to?.code],
      ['TCGA study', result.compared_to?.name],
      ['Cell lines', result.total],
      ['Next offset', result.next_offset],
    ),
    titled(
      2,
      'Available TCGA comparisons',
      table(
        ['TCGA code', 'Study name'],
        result.available_comparisons.map(({ code, name }) => [code, name]),
      ),
    ),
    titled(
      2,
      'Cell lines',
      table(
        [
          'Cell line',
          'Cancer cell line',
          'Primary disease',
          'Disease subtype',
          'Primary/Metastasis',
          'Patient',
          'Sample collection site',
          'Cellosaurus ID',
        ],
        result.cell_lines.map((line) => [
          line.cell_line,
          line.cancer_cell_line,
          line.primary_disease,
          line.disease_subtype,
          line.primary_or_metastasis,
          line.patient,
          line.sample_collection_site,
          line.cellosaurus_id,
        ]),
      ),
    ),
    titled(
      2,
      'TCGA tumor comparisons',
      table(
        [
          'Cell line',
          'TCGA code',
          'Study name',
          'Rank',
          'Enrichment score',
          'Spearman correlation',
        ],
        result.cell_lines.flatMap((line) =>
          line.comparisons.map((comp) => [
            line.cell_line,
            comp.tcga_code,
            comp.tcga_name,
            comp.rank,
            comp.enrichment_score,
            comp.correlation,
          ]),
        ),
      ),
    ),
    titled(
      2,
      'Cell line expression (nTPM)',
      table(
        ['Cell line', 'Gene', 'Ensembl ID', 'nTPM'],
        result.cell_lines.flatMap((line) =>
          (line.expression ?? []).map((reading) => [
            line.cell_line,
            reading.symbol,
            reading.ensembl_id,
            reading.ntpm,
          ]),
        ),
      ),
    ),
    facts(['Comparability', result.comparability]),
    titled(
      2,
      'Genes',
      table(
        ['Gene', 'Ensembl ID', 'UniProt', 'Description', 'Asked as', 'Also a synonym of'],
        result.genes.map((gene) => [
          link(gene.symbol, gene.page_url),
          gene.ensembl_id,
          gene.uniprot,
          gene.description,
          gene.inputs,
          gene.also_synonym_of,
        ]),
      ),
    ),
    facts(['Deferred', result.deferred]),
    unresolvedTables(result),
  );
