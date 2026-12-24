/**
 * @fileoverview Generated and adversarial input for every tool, on an atlas that finds
 * nothing: no crash, no server path or stack in an error, and no polluted prototype.
 * @module tests/fuzz/tools.fuzz.test
 */

import { fuzzTool } from '@cyanheads/mcp-ts-core/testing/fuzz';
import { describe, expect, it, vi } from 'vitest';
import type { allToolDefinitions } from '@/mcp-server/tools/definitions/index.js';
import { flush } from '../helpers/clock.js';
import { SEARCH_URL, sends } from '../helpers/fake-atlas.js';
import { PLASMA_TSV } from '../helpers/plasma-rows.js';
import { useTool } from '../helpers/tool-bench.js';

/**
 * Moves the clock whenever something waits for it. `settle` won't do: `fuzzTool` loads
 * its generators first, which takes real time and no timer.
 */
async function run<T>(work: Promise<T>): Promise<T> {
  let isDone = false;
  const finish = () => {
    isDone = true;
  };
  work.then(finish, finish);
  for (await flush(); !isDone; await flush()) {
    if (vi.getTimerCount() > 0) await vi.advanceTimersToNextTimerAsync();
  }
  return await work;
}

type ToolName = (typeof allToolDefinitions)[number]['name'];

describe.each<ToolName>([
  'hpa_search_genes',
  'hpa_get_expression',
  'hpa_get_gene',
  'hpa_get_images',
  'hpa_get_cancer_evidence',
  'hpa_find_cell_lines',
  'hpa_search_disease_proteins',
  'hpa_list_reference',
])('%s', (name) => {
  const bench = useTool(async () => {
    const { allToolDefinitions: tools } = await import('@/mcp-server/tools/definitions/index.js');
    const tool = tools.find((one) => one.name === name);
    if (!tool) throw new Error(`No tool is named ${name}.`);
    return tool;
  });

  it('survives whatever it is sent', async () => {
    bench.atlas.on(SEARCH_URL, sends('[]', { headers: { 'x-total-results': '0' } }));
    await bench.readFiles(
      ['blood_pea_disease_de', PLASMA_TSV],
      'rna_cell_lines',
      'rna_cell_line_tcga_comparison',
    );
    const report = await run(
      fuzzTool(bench.tool, { numRuns: 60, numAdversarial: 40, seed: 20_261_224 }),
    );
    expect(report.crashes).toEqual([]);
    expect(report.leaks).toEqual([]);
    expect(report.prototypePollution).toBe(false);
    expect(report.totalRuns).toBeGreaterThanOrEqual(60);
  });
});
