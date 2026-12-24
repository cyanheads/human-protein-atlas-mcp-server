#!/usr/bin/env node
/**
 * @fileoverview human-protein-atlas-mcp-server MCP server entry point.
 * @module index
 */

import { createApp } from '@cyanheads/mcp-ts-core';
import { echoTool } from './mcp-server/tools/definitions/echo.tool.js';

await createApp({
  name: 'human-protein-atlas-mcp-server',
  title: 'human-protein-atlas-mcp-server',
  tools: [echoTool],
  usageReporting: { endpoint: 'https://telemetry.cyanheads.com/v1/reports' },
});
