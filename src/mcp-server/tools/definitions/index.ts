/**
 * @fileoverview Every tool the server registers.
 * @module mcp-server/tools/definitions
 */

import { findCellLinesTool } from './find-cell-lines.tool.js';
import { getCancerEvidenceTool } from './get-cancer-evidence.tool.js';
import { getExpressionTool } from './get-expression.tool.js';
import { getGeneTool } from './get-gene.tool.js';
import { getImagesTool } from './get-images.tool.js';
import { listReferenceTool } from './list-reference.tool.js';
import { searchDiseaseProteinsTool } from './search-disease-proteins.tool.js';
import { searchGenesTool } from './search-genes.tool.js';

export const allToolDefinitions = [
  searchGenesTool,
  getExpressionTool,
  getGeneTool,
  getImagesTool,
  getCancerEvidenceTool,
  findCellLinesTool,
  searchDiseaseProteinsTool,
  listReferenceTool,
];
