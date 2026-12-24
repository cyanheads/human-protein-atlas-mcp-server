/**
 * @fileoverview Tests for an answer made of several parts: what is kept when one
 * fails, and which failures end the call.
 * @module tests/shared/settle-parts.test
 */

import {
  rateLimited,
  serializationError,
  serviceUnavailable,
  validationError,
} from '@cyanheads/mcp-ts-core/errors';
import type { MockContextLogger } from '@cyanheads/mcp-ts-core/testing';
import { describe, expect, it } from 'vitest';
import {
  describeUnavailable,
  settleDetails,
  settleParts,
} from '@/mcp-server/shared/settle-parts.js';
import { ReleaseChanged } from '@/services/vocabulary/release.js';
import { createScope } from '../helpers/request-scope.js';

const PARTS = ['tissue_rna', 'cell_type_rna', 'cancer_rna'] as const;

const DOWN = serviceUnavailable('Down.', { reason: 'upstream_unavailable' });
const BUSY = rateLimited('Busy.', { reason: 'upstream_busy', retryAfter: 12 });

/** Reads each part as its value, or fails with its error. */
const reading =
  (outcomes: Readonly<Record<string, unknown>>) =>
  async (part: string): Promise<unknown> => {
    const outcome = outcomes[part];
    if (outcome instanceof Error) throw outcome;
    return outcome;
  };

describe('the parts of an answer', () => {
  it('are all kept when all were read', async () => {
    const scope = createScope();
    const settled = await settleParts(
      scope,
      PARTS,
      reading({ tissue_rna: 1, cell_type_rna: undefined, cancer_rna: 3 }),
    );
    expect([...settled.done]).toEqual([
      ['tissue_rna', 1],
      ['cell_type_rna', undefined],
      ['cancer_rna', 3],
    ]);
    expect(settled.failed).toEqual([]);
    expect((scope.ctx.log as MockContextLogger).calls).toEqual([]);
  });

  it('are kept without the ones that failed, which are named with their reason', async () => {
    const scope = createScope();
    const settled = await settleParts(
      scope,
      PARTS,
      reading({ tissue_rna: DOWN, cell_type_rna: 2, cancer_rna: BUSY }),
    );
    expect([...settled.done]).toEqual([['cell_type_rna', 2]]);
    expect(settled.failed).toEqual([
      { part: 'tissue_rna', reason: 'upstream_unavailable' },
      { part: 'cancer_rna', reason: 'upstream_busy', retryAfter: 12 },
    ]);
    const { calls } = scope.ctx.log as MockContextLogger;
    expect(calls.map(({ level }) => level)).toEqual(['warning', 'warning']);
  });

  it('are none when none were asked for', async () => {
    const settled = await settleParts(createScope(), [], reading({}));
    expect(settled.done.size).toBe(0);
    expect(settled.failed).toEqual([]);
  });

  it('end the call with the first failure when none was read', async () => {
    const reads = reading({ tissue_rna: BUSY, cell_type_rna: DOWN, cancer_rna: DOWN });
    await expect(settleParts(createScope(), PARTS, reads)).rejects.toBe(BUSY);
  });

  it('do not end the call as details of an answer, even when none was read', async () => {
    const reads = reading({ tissue_rna: BUSY, cell_type_rna: DOWN, cancer_rna: DOWN });
    const { done, failed } = await settleDetails(createScope(), PARTS, reads);
    expect(done.size).toBe(0);
    expect(failed.map(({ part }) => part)).toEqual(PARTS);

    const bug = new TypeError('x is undefined');
    const buggy = reading({ tissue_rna: 1, cell_type_rna: bug, cancer_rna: 3 });
    await expect(settleDetails(createScope(), PARTS, buggy)).rejects.toBe(bug);
  });

  it.each([
    ['a release that changed', new ReleaseChanged()],
    ['a bug', new TypeError('x is undefined')],
    ['an input to fix', validationError('No such name.', { reason: 'unknown_name' })],
    ['an error without a reason', serviceUnavailable('Down.')],
  ])('end the call for %s, whatever was read', async (_what, error) => {
    const reads = reading({ tissue_rna: 1, cell_type_rna: error, cancer_rna: DOWN });
    await expect(settleParts(createScope(), PARTS, reads)).rejects.toBe(error);
  });

  it('end the call when the caller has left, even when all were read', async () => {
    const caller = new AbortController();
    const reason = new Error('Cancelled by the user.');
    const scope = createScope({ callerSignal: caller.signal });
    const settling = settleParts(scope, PARTS, async (part) => {
      if (part === 'cancer_rna') caller.abort(reason);
      return part;
    });
    await expect(settling).rejects.toBe(reason);
  });
});

describe('the notice about parts that failed', () => {
  const failed = (part: string, retryAfter?: number) => ({
    part,
    reason: 'upstream_unavailable',
    ...(retryAfter !== undefined && { retryAfter }),
  });
  const changed = (part: string) => ({ part, reason: 'upstream_changed' });

  it('is none when none failed', () => {
    expect(describeUnavailable([], 'sources')).toEqual([]);
  });

  it('says what to ask for again, and when', () => {
    expect(describeUnavailable([failed('cancer_rna')], 'sources')).toEqual([
      'This answer lacks cancer_rna, which could not be read. Ask for it again in a minute by name in sources.',
    ]);
    expect(
      describeUnavailable([failed('a', 5), failed('b', 1800), failed('c')], 'evidence'),
    ).toEqual([
      'This answer lacks a, b, and c, which could not be read. Ask for them again in 1,800 seconds by name in evidence.',
    ]);
  });

  it('says that asking again is no use when the atlas has changed', () => {
    expect(describeUnavailable([changed('a'), changed('b')], 'sources')).toEqual([
      'This answer lacks a and b, which could not be read. Asking again gives the same: HPA no longer sends it in the expected form.',
    ]);
  });

  it('says to ask again when one of the parts can come back', () => {
    expect(describeUnavailable([changed('a'), failed('b')], 'evidence')).toEqual([
      'This answer lacks a and b, which could not be read. Ask for them again in a minute by name in evidence.',
    ]);
  });

  it('comes with the reason of a changed answer', async () => {
    const gone = serializationError('No such column.', { reason: 'upstream_changed' });
    const { failed: parts } = await settleParts(
      createScope(),
      PARTS,
      reading({ tissue_rna: 1, cell_type_rna: gone, cancer_rna: 3 }),
    );
    expect(describeUnavailable(parts, 'sources')[0]).toContain('Asking again gives the same');
  });
});
