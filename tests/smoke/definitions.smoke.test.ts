/**
 * @fileoverview Smoke check that every registered tool is named and read-only.
 * @module tests/smoke/definitions.smoke.test
 */

import { expect, it } from 'vitest';
import { allToolDefinitions } from '@/mcp-server/tools/definitions/index.js';

it('registers eight read-only hpa_* tools', () => {
  expect(allToolDefinitions.map(({ name }) => name).toSorted()).toEqual([
    'hpa_find_cell_lines',
    'hpa_get_cancer_evidence',
    'hpa_get_expression',
    'hpa_get_gene',
    'hpa_get_images',
    'hpa_list_reference',
    'hpa_search_disease_proteins',
    'hpa_search_genes',
  ]);
  for (const { annotations } of allToolDefinitions) expect(annotations?.readOnlyHint).toBe(true);
});
