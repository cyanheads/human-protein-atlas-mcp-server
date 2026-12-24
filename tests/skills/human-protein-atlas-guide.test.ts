/**
 * @fileoverview Tests that the published skill speaks of the tools as they are: every
 * tool, field, and value it names in a code span is in the schemas.
 * @module tests/skills/human-protein-atlas-guide.test
 */

import { readFileSync } from 'node:fs';
import { z } from '@cyanheads/mcp-ts-core';
import { expect, it } from 'vitest';
import { allToolDefinitions } from '@/mcp-server/tools/definitions/index.js';

const NAME = 'human-protein-atlas-guide';
const SKILL = readFileSync(new URL(`../../skills/${NAME}/SKILL.md`, import.meta.url), 'utf8');
const [, frontmatter = '', body = ''] = SKILL.split(/^---$/m);

/** Every field name and every choice of a published schema, at any depth. */
function wordsOf(schema: unknown): string[] {
  if (typeof schema !== 'object' || schema === null) return [];
  const { enum: choices, properties } = schema as Record<string, unknown>;
  return [
    ...(Array.isArray(choices) ? choices.map(String) : []),
    ...(typeof properties === 'object' && properties !== null ? Object.keys(properties) : []),
    ...Object.values(schema).flatMap(wordsOf),
  ];
}

const schemasOf = ({ input, output }: (typeof allToolDefinitions)[number]) => ({
  input: wordsOf(z.toJSONSchema(input as z.ZodType, { io: 'input' })),
  output: wordsOf(z.toJSONSchema(output as z.ZodType, { io: 'output' })),
});
const TOOLS = new Map(allToolDefinitions.map((tool) => [tool.name as string, schemasOf(tool)]));

it('is named as its folder, and introduces the tools by their prefix', () => {
  expect(frontmatter).toMatch(new RegExp(`^name: ${NAME}$`, 'm'));
  expect(frontmatter).toContain('hpa_* tools');
});

it('names only what the tools have', () => {
  const known = new Set([
    ...TOOLS.keys(),
    ...[...TOOLS.values()].flatMap(({ input, output }) => [...input, ...output]),
  ]);
  const spans = new Set([...body.matchAll(/`([^`]+)`/g)].map(([, span = '']) => span));
  expect(spans.size).toBeGreaterThan(20);
  expect([...spans].filter((span) => !known.has(span))).toEqual([]);
});

it.each([
  ['hpa_get_expression', 'input', ['focus']],
  ['hpa_get_expression', 'output', ['next_name', 'fold_over_next', 'as_strong_elsewhere']],
  ['hpa_get_images', 'input', ['gene', 'antibody']],
  ['hpa_get_images', 'output', ['pictures_read', 'antibody_id']],
  ['hpa_get_gene', 'output', ['also_targets', 'secretome_location']],
  ['hpa_get_cancer_evidence', 'output', ['methods', 'strength']],
  ['hpa_search_genes', 'input', ['genes', 'limit', 'value_limits']],
  [
    'hpa_search_genes',
    'output',
    ['unmeasured_excluded', 'predicted_membrane', 'stained_plasma_membrane', 'candidates'],
  ],
] as const)('sends the reader of %s to its %s', (tool, side, fields) => {
  expect(TOOLS.get(tool)?.[side]).toEqual(expect.arrayContaining([...fields]));
});
