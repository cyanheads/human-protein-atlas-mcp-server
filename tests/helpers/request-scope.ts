/**
 * @fileoverview The scope of one tool call, on a small snapshot of release 26.0.
 * @module tests/helpers/request-scope
 */

import type { Context } from '@cyanheads/mcp-ts-core';
import { createMockContext } from '@cyanheads/mcp-ts-core/testing';
import { type Mock, vi } from 'vitest';
import { startBudget } from '@/services/atlas/call-budget.js';
import { decodeSnapshot } from '@/services/vocabulary/snapshot.js';
import type { ReleaseId, RequestScope, Snapshot } from '@/services/vocabulary/types.js';
import { SNAPSHOT_JSON } from './fixtures.js';

/** Seven genes, and the columns and names the fixtures use. */
export const TEST_SNAPSHOT: Snapshot = await decodeSnapshot(SNAPSHOT_JSON, 'bundled');

export interface ScopeOptions {
  /** The caller's own cancellation. */
  readonly callerSignal?: AbortSignal;
  /** What asking for the release does. Nothing, unless said otherwise. */
  readonly confirmRelease?: () => Promise<void>;
  readonly ctx?: Context;
  /** The scope's release and its snapshot's. */
  readonly release?: ReleaseId;
  /** Parts of the snapshot to replace. */
  readonly snapshot?: Partial<Snapshot>;
  /** The time for the call. */
  readonly totalMs?: number;
}

export interface TestScope extends RequestScope {
  readonly confirmRelease: Mock<() => Promise<void>>;
  /** What `atEnd` was given, in order. */
  readonly endings: readonly (() => void)[];
}

/** Starts the call's clock, so fake the clock first. */
export function createScope({
  callerSignal,
  confirmRelease = () => Promise.resolve(),
  ctx = createMockContext(callerSignal && { signal: callerSignal }),
  release = TEST_SNAPSHOT.release,
  snapshot,
  totalMs,
}: ScopeOptions = {}): TestScope {
  const endings: (() => void)[] = [];
  return {
    atEnd: (write) => void endings.push(write),
    budget: startBudget(callerSignal, totalMs),
    confirmRelease: vi.fn(confirmRelease),
    ctx,
    endings,
    notices: [],
    release,
    snapshot: { ...TEST_SNAPSHOT, release, ...snapshot },
  };
}
