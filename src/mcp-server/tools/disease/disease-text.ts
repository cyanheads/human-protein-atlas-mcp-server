/**
 * @fileoverview Plasma changes in disease as Markdown: what was compared, how many
 * rows each platform has, and one page of rows.
 * @module mcp-server/tools/disease/disease-text
 */

import { unresolvedTables } from '@/mcp-server/shared/gene-tables.js';
import { facts, link, sections, table, titled } from '@/mcp-server/shared/render.js';
import type { DiseaseOutput } from './disease-output.js';

export const renderDiseaseProteins = (result: DiseaseOutput): string =>
  sections(
    facts(
      ['Compared with', result.applied_control],
      ['Rows', result.total],
      ['Next offset', result.next_offset],
    ),
    titled(
      2,
      'Rows by platform',
      table(
        ['Control', 'Platform', 'Rows'],
        result.groups.map(({ control, platform, total }) => [control, platform, total]),
      ),
    ),
    titled(
      2,
      'Plasma protein changes',
      table(
        [
          'Protein',
          'Description',
          'Disease',
          'Disease class',
          'Control',
          'Platform',
          'log2 fold change',
          'Adjusted p',
          'p as published',
          'Model importance',
          'Chosen in runs of 100',
          'Assay',
          'Ensembl ID',
          'UniProt',
          'Asked as',
          'Also a synonym of',
        ],
        result.rows.map((row) => [
          link(row.symbol, row.page_url),
          row.description,
          row.disease,
          row.disease_class,
          row.control,
          row.platform,
          row.log2_fold_change,
          row.adjusted_p,
          row.adjusted_p_text,
          row.model_importance,
          row.model_selected_in,
          row.assay_id,
          row.ensembl_id,
          row.uniprot,
          row.inputs,
          row.also_synonym_of,
        ]),
      ),
    ),
    unresolvedTables(result),
  );
