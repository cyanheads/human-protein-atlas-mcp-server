/**
 * @fileoverview Tests for pages: the `limit` and `offset` a caller can send, and what
 * happens to a limit over the cap, lowered or refused.
 * @module tests/shared/limits.test
 */

import { z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode, McpError } from '@cyanheads/mcp-ts-core/errors';
import type { MockContextLogger } from '@cyanheads/mcp-ts-core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { importFresh } from '../helpers/fake-atlas.js';
import { createScope } from '../helpers/request-scope.js';

let limits: typeof import('@/mcp-server/shared/limits.js');

/** With `HPA_CLAMP_LIMITS` as it is given, or unset. */
async function load(clampLimits?: string): Promise<void> {
  vi.stubEnv('HPA_CLAMP_LIMITS', clampLimits);
  limits = await importFresh(() => import('@/mcp-server/shared/limits.js'));
}

beforeEach(() => load());
afterEach(() => void vi.unstubAllEnvs());

const TOOL = 'hpa_search_genes';
const logged = (scope: ReturnType<typeof createScope>) =>
  (scope.ctx.log as MockContextLogger).calls.map(({ level }) => level);

describe('a limit', () => {
  it.each([undefined, 'true', 'false'])(
    'below or at the cap is used as it is, with HPA_CLAMP_LIMITS %s',
    async (setting) => {
      await load(setting);
      const scope = createScope();
      expect(limits.applyLimit(scope, TOOL, 1, 25, 1000)).toBe(1);
      expect(limits.applyLimit(scope, TOOL, 999, 25, 1000)).toBe(999);
      expect(limits.applyLimit(scope, TOOL, 1000, 25, 1000)).toBe(1000);
      expect(scope.notices).toEqual([]);
      expect(logged(scope)).toEqual([]);
    },
  );

  it.each([undefined, 'true', ''])(
    'above the cap is lowered and said, with HPA_CLAMP_LIMITS %j',
    async (setting) => {
      await load(setting);
      const scope = createScope();
      expect(limits.applyLimit(scope, TOOL, 5000, 25, 1000)).toBe(1000);
      expect(scope.notices).toEqual([
        'limit was 5,000; this tool returns at most 1,000 per call. If the answer has a next_offset, pass it to continue.',
      ]);
      expect(logged(scope)).toEqual(['info']);
      expect(limits.applyLimit(scope, TOOL, 1001, 25, 1000)).toBe(1000);
    },
  );

  it('above the cap is refused when limits are not to be lowered', async () => {
    await load('false');
    const scope = createScope();
    let error: unknown;
    try {
      limits.applyLimit(scope, TOOL, 1001, 25, 1000);
    } catch (thrown) {
      error = thrown;
    }
    if (!(error instanceof McpError)) throw new Error('Not refused.', { cause: error });
    expect(error.code).toBe(JsonRpcErrorCode.ValidationError);
    expect(error.message).toBe('limit was 1,001, and this tool returns at most 1,000 per call.');
    expect(error.data).toEqual({ reason: 'limit_too_large', requested: 1001, cap: 1000 });
    expect(scope.notices).toEqual([]);
  });

  it.each([undefined, 'false'])(
    'that is the default passes without a word even above the cap, with HPA_CLAMP_LIMITS %s',
    async (setting) => {
      await load(setting);
      const scope = createScope();
      expect(limits.applyLimit(scope, TOOL, 50, 50, 20)).toBe(20);
      expect(scope.notices).toEqual([]);
      expect(logged(scope)).toEqual([]);
    },
  );

  it('says what it counts when that is not the rows of the answer', async () => {
    const scope = createScope();
    limits.applyLimit(scope, TOOL, 300, 10, 200, 'names for each gene and source');
    expect(scope.notices[0]).toContain('at most 200 names for each gene and source per call.');
    await load('false');
    expect(() =>
      limits.applyLimit(scope, TOOL, 300, 10, 200, 'names for each gene and source'),
    ).toThrow('at most 200 names for each gene and source per call.');
  });

  it('omits next_offset when the tool does not page by offset', () => {
    const scope = createScope();
    expect(limits.applyLimit(scope, 'hpa_get_cancer_evidence', 50, 5, 20, 'genes', false)).toBe(20);
    expect(scope.notices).toEqual(['limit was 50; this tool returns at most 20 genes per call.']);
  });

  it('names a custom limit and offset field in notices and limit_too_large', async () => {
    const scope = createScope();
    expect(
      limits.applyLimit(
        scope,
        'hpa_get_gene',
        1500,
        25,
        1000,
        'partners per gene',
        true,
        'partner_limit',
        'partner_offset',
      ),
    ).toBe(1000);
    expect(scope.notices).toEqual([
      'partner_limit was 1,500; this tool returns at most 1,000 partners per gene per call. If the answer has a next_offset, pass it as partner_offset to continue.',
    ]);
    expect(logged(scope)).toEqual(['info']);

    await load('false');
    const strictScope = createScope();
    let error: unknown;
    try {
      limits.applyLimit(
        strictScope,
        'hpa_get_gene',
        1500,
        25,
        1000,
        'partners per gene',
        true,
        'partner_limit',
        'partner_offset',
      );
    } catch (thrown) {
      error = thrown;
    }
    if (!(error instanceof McpError)) throw new Error('Not refused.', { cause: error });
    expect(error.code).toBe(JsonRpcErrorCode.ValidationError);
    expect(error.message).toBe(
      'partner_limit was 1,500, and this tool returns at most 1,000 partners per gene per call.',
    );
    expect(error.data).toEqual({ reason: 'limit_too_large', requested: 1500, cap: 1000 });
    expect(strictScope.notices).toEqual([]);
  });
});

describe('a gene list cap', () => {
  const resolved = (count: number) =>
    Array.from({ length: count }, (_, index) => ({
      gene: { ensemblId: `ENSG${String(index + 1).padStart(11, '0')}` },
    }));

  it.each([undefined, 'true', 'false'])(
    'reads every gene at or below the cap, with HPA_CLAMP_LIMITS %s',
    async (setting) => {
      await load(setting);
      const scope = createScope();
      const input = resolved(20);
      const result = limits.applyGeneCap(scope, 'hpa_get_gene', input, 20);
      expect(result.read).toEqual(input);
      expect(result.deferred).toEqual([]);
      expect(logged(scope)).toEqual([]);
    },
  );

  it.each([undefined, 'true', ''])(
    'reads up to the cap and defers the rest in order, with HPA_CLAMP_LIMITS %j',
    async (setting) => {
      await load(setting);
      const scope = createScope();
      const input = resolved(23);
      const result = limits.applyGeneCap(scope, 'hpa_get_gene', input, 20);
      expect(result.read).toHaveLength(20);
      expect(result.deferred).toEqual(['ENSG00000000021', 'ENSG00000000022', 'ENSG00000000023']);
      expect(logged(scope)).toEqual(['info']);
    },
  );

  it('refuses an over-cap list as too_many_genes when clamping is off', async () => {
    await load('false');
    const scope = createScope();
    let error: unknown;
    try {
      limits.applyGeneCap(scope, 'hpa_get_gene', resolved(23), 20);
    } catch (thrown) {
      error = thrown;
    }
    if (!(error instanceof McpError)) throw new Error('Not refused.', { cause: error });
    expect(error.code).toBe(JsonRpcErrorCode.ValidationError);
    expect(error.message).toBe('23 genes were given, and this tool reads at most 20 per call.');
    expect(error.data).toEqual({ reason: 'too_many_genes', requested: 23, cap: 20 });
    expect(scope.notices).toEqual([]);
  });
});

describe('the next offset', () => {
  it.each([
    ['the first page', 0, 10, 25, 10],
    ['a page in the middle', 10, 10, 25, 20],
    ['the last page', 20, 5, 25, undefined],
    ['a page that ends with the last row', 15, 10, 25, undefined],
    ['the only page', 0, 25, 25, undefined],
    ['a page past the end', 30, 0, 25, undefined],
    ['nothing found', 0, 0, 0, undefined],
  ])('of %s', (_what, offset, returned, total, expected) => {
    expect(limits.nextOffset(offset, returned, total)).toBe(expected);
  });
});

describe('an offset no list can reach', () => {
  it.each([1e300, Number.MAX_SAFE_INTEGER + 1])('is refused: %d', (offset) => {
    const { error } = limits.offsetInput().safeParse(offset);
    expect(error?.issues.map(({ message }) => message)).toEqual(['Larger than any list.']);
  });

  it('is told from the largest one that can be counted', () => {
    expect(limits.offsetInput().parse(Number.MAX_SAFE_INTEGER)).toBe(Number.MAX_SAFE_INTEGER);
  });
});

describe('an offset past the end', () => {
  it.each([
    [25, 25, ['offset 25 is past the end: the total is 25.']],
    [1_000_000, 1234, ['offset 1,000,000 is past the end: the total is 1,234.']],
    [24, 25, []],
    [0, 25, []],
    [0, 0, []],
  ])('of %i in %i rows', (offset, total, notices) => {
    const scope = createScope();
    limits.noteOffsetPastEnd(scope, offset, total);
    expect(scope.notices).toEqual(notices);
  });

  it('names a custom offset field when given', () => {
    const scope = createScope();
    limits.noteOffsetPastEnd(scope, 250, 242, 'partner_offset');
    expect(scope.notices).toEqual(['partner_offset 250 is past the end: the total is 242.']);
    const empty = createScope();
    limits.noteOffsetPastEnd(empty, 25, 0, 'partner_offset');
    expect(empty.notices).toEqual([]);
  });
});

describe('the inputs', () => {
  const messageOf = (schema: z.ZodType, value: unknown) =>
    schema.safeParse(value).error?.issues[0]?.message;

  it.each([
    [undefined, 25],
    ['', 25],
    ['  ', 25],
    [7, 7],
    ['7', 7],
    [' 100 ', 100],
    ['1e2', 100],
    [1_000_000_000, 1_000_000_000],
  ])('take a limit of %j as %i', (value, expected) => {
    expect(limits.limitInput(25, 'Rows.').parse(value)).toBe(expected);
  });

  it.each(['ten', '10 rows', '0x10', 2.5, '2.5', true, null, [10]])(
    'refuse a limit of %j in plain words',
    (value) => {
      expect(messageOf(limits.limitInput(25, 'Rows.'), value)).toBe('Must be a whole number.');
    },
  );

  it('refuse a limit below the minimum, which may be zero', () => {
    expect(limits.limitInput(25, 'Rows.').safeParse(0).success).toBe(false);
    expect(limits.limitInput(25, 'Rows.').safeParse('-1').success).toBe(false);
    expect(limits.limitInput(25, 'Rows.', 0).parse(0)).toBe(0);
  });

  it('state a minimum and a default, and no maximum', () => {
    const schema = z.toJSONSchema(z.object({ limit: limits.limitInput(25, 'Rows.') }), {
      io: 'input',
    });
    expect(schema.properties?.limit).toEqual({
      type: 'integer',
      minimum: 1,
      default: 25,
      description: 'Rows.',
    });
  });

  it('leave optionalLimitInput without a static default', () => {
    const optional = limits.optionalLimitInput('Genes.');
    expect(optional.parse(undefined)).toBeUndefined();
    expect(optional.parse('')).toBeUndefined();
    expect(optional.parse('10')).toBe(10);
    expect(optional.safeParse(0).success).toBe(false);
    const schema = z.toJSONSchema(z.object({ limit: optional }), { io: 'input' });
    expect(schema.properties?.limit).toEqual({
      type: 'integer',
      minimum: 1,
      description: 'Genes.',
    });
  });

  it('take an offset, which starts at zero', () => {
    const offset = limits.offsetInput();
    expect(offset.parse(undefined)).toBe(0);
    expect(offset.parse('')).toBe(0);
    expect(offset.parse('40')).toBe(40);
    expect(offset.safeParse(-1).success).toBe(false);
    expect(messageOf(offset, 1.5)).toBe('Must be a whole number.');
  });

  it('take any number as text, small ones with an exponent too', () => {
    const p = limits.numberInput(z.number().min(0).max(1).optional());
    expect(p.parse('1.5E-8')).toBe(1.5e-8);
    expect(p.parse('0.05')).toBe(0.05);
    expect(p.parse('.05')).toBe(0.05);
    expect(p.parse('1.')).toBe(1);
    expect(p.safeParse('.').success).toBe(false);
    expect(p.safeParse('0,05').success).toBe(false);
    expect(p.parse(' ')).toBeUndefined();
    expect(p.safeParse('2').success).toBe(false);
  });

  it.each(['0,05', '1,000', '0x1', '1e', 'NaN', '5%', '1 0'])('do not guess at %j', (sent) => {
    expect(limits.numberInput(z.number().optional()).safeParse(sent).success).toBe(false);
  });
});
