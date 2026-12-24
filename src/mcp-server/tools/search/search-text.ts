/**
 * @fileoverview A gene search as Markdown. Places, survival results, tumor protein, and
 * classes have a table each, with a row for each gene and name, so 1,000 genes read like one.
 * @module mcp-server/tools/search/search-text
 */

import { geneLabels, unresolvedTables } from '@/mcp-server/shared/gene-tables.js';
import { facts, link, sections, table, titled } from '@/mcp-server/shared/render.js';
import { survivalTable } from '@/mcp-server/shared/survival.js';
import { tumorChangesTable } from '@/mcp-server/shared/tumor-changes.js';
import type { SearchOutput } from './search-output.js';

export function renderSearch(result: SearchOutput): string {
  const { genes } = result;
  const label = geneLabels(genes);
  return sections(
    facts(
      ['Genes that meet every filter', result.total],
      ['Left out, not measured at a limited place', result.unmeasured_excluded],
      ['Next offset', result.next_offset],
    ),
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
          'Predicted membrane',
          'Stained at plasma membrane',
          'Main locations',
          'Additional locations',
          'Location reliability',
          'Secretome location',
          'Page',
        ],
        genes.map((gene) => [
          gene.symbol,
          gene.description,
          gene.inputs,
          gene.also_synonym_of,
          gene.ensembl_id,
          gene.uniprot,
          gene.predicted_membrane,
          gene.stained_plasma_membrane,
          gene.main_locations,
          gene.additional_locations,
          gene.location_reliability,
          gene.secretome_location,
          link(gene.symbol, gene.page_url),
        ]),
      ),
    ),
    titled(
      2,
      'Values at the places filtered by',
      table(
        ['Gene', 'Source', 'Name', 'Value', 'Level', 'Unit'],
        genes.flatMap((gene) =>
          gene.values.map(({ source, name, value, level, unit }) => [
            label(gene),
            source,
            name,
            value,
            level,
            unit,
          ]),
        ),
      ),
    ),
    titled(
      2,
      'Survival in the cancer filtered by',
      survivalTable(
        genes.flatMap((gene) =>
          (gene.survival ?? []).map((result) => [label(gene), result] as const),
        ),
      ),
    ),
    titled(
      2,
      'Protein in tumor against normal tissue, in the cancer filtered by',
      tumorChangesTable(
        genes.flatMap((gene) =>
          (gene.tumor_protein ?? []).map((change) => [label(gene), change] as const),
        ),
      ),
    ),
    titled(
      2,
      'Specificity classes',
      table(
        ['Gene', 'Source', 'Among neurons', 'Class', 'Score', 'Elevated in'],
        genes.flatMap((gene) =>
          gene.classes.map((entry) => [
            label(gene),
            entry.source,
            entry.among_neurons,
            entry.class,
            entry.score,
            entry.elevated_in,
          ]),
        ),
      ),
    ),
    titled(
      2,
      'Protein classes',
      table(
        ['Gene', 'Protein classes'],
        genes.map((gene) => [label(gene), gene.protein_classes]),
      ),
    ),
    titled(
      2,
      'What each filter matches alone',
      table(
        ['Filter', 'Genes'],
        (result.filter_counts ?? []).map(({ filter, count }) => [filter, count]),
      ),
    ),
    unresolvedTables(result),
  );
}
