/**
 * @fileoverview The scope each tool call runs in: one budget, one release, and a
 * second run when the release changes before the answer is ready.
 * @module services/vocabulary/release
 */

import type { Context } from '@cyanheads/mcp-ts-core';
import { requestContextService } from '@cyanheads/mcp-ts-core/utils';
import { type CallBudget, startBudget, waitFor } from '@/services/atlas/call-budget.js';
import { ReleaseInUse } from './release-in-use.js';
import { openSnapshot } from './snapshot-store.js';
import type { ReleaseId, RequestScope, Snapshot } from './types.js';

/** HPA moved to another release while a call was running. */
export class ReleaseChanged extends Error {
  override readonly name = 'ReleaseChanged';
}

// ── The release of this process ─────────────────────────────────────────

let opening: Promise<ReleaseInUse> | undefined;
let inUse: ReleaseInUse | undefined;

/** Reads the snapshot on first use. After a failure, the next call tries again. */
function openRelease(): Promise<ReleaseInUse> {
  opening ??= openSnapshot(
    requestContextService.createRequestContext({ operation: 'openSnapshot' }),
  ).then(
    (snapshot) => {
      inUse = new ReleaseInUse(snapshot);
      return inUse;
    },
    (error: unknown) => {
      opening = undefined;
      throw error;
    },
  );
  return opening;
}

export interface ReleaseStatus {
  /** Epoch milliseconds of the last check that HPA answered. */
  readonly checkedAt?: number;
  readonly origin: Snapshot['origin'];
  readonly release: ReleaseId;
}

/** @throws {Error} outside `withRelease`, before any call has opened a snapshot. */
export function getReleaseStatus(): ReleaseStatus {
  if (!inUse) throw new Error('No snapshot is open. Ask for the status inside withRelease.');
  const { checkedAt, snapshot } = inUse;
  return {
    release: snapshot.release,
    origin: snapshot.origin,
    ...(checkedAt !== undefined && { checkedAt }),
  };
}

/** For shutdown: stops a release check or snapshot build under way, and leaves no timer. */
export async function closeRelease(): Promise<void> {
  const opened = opening;
  opening = undefined;
  inUse = undefined;
  await opened?.then(
    (release) => release.close(),
    () => undefined, // Its callers have the error, and there is nothing to close.
  );
}

// ── One call ────────────────────────────────────────────────────────────

/**
 * Runs a tool call on one release. It starts the call's budget, pins the snapshot,
 * and asks HPA for its release when the last answer is over 10 minutes old, beside
 * the call's own requests. When the release changes before the answer is ready, the
 * call runs once more on the new one. Then `release` and what the run registered
 * with `atEnd` are written to `ctx`.
 *
 * @param run Called again for a second run, so it keeps nothing outside its scope.
 * @throws what the last run threw, or the caller's own cancellation, as it came.
 */
export async function withRelease<T>(
  ctx: Context,
  run: (scope: RequestScope) => Promise<T>,
): Promise<T> {
  using budget = startBudget(ctx.signal);
  const release = await waitFor(openRelease(), budget.signal);
  const hasAsked = release.isCheckDue;
  if (hasAsked) release.startCheck();
  if (release.checkToWaitFor) await waitFor(release.checkToWaitFor, budget.signal);

  const { snapshot } = release;
  const first = createAttempt(ctx, budget, snapshot, confirmWith(release, budget, hasAsked));
  const [outcome] = await Promise.allSettled([run(first.scope)]);
  ctx.signal.throwIfAborted();
  if (release.check) await waitUnlessTimeIsUp(release.check, budget, ctx.signal);

  if (release.snapshot === snapshot) {
    if (outcome.status === 'rejected') throw outcome.reason;
    accept(first, release);
    return outcome.value;
  }

  const second = createAttempt(ctx, budget, release.snapshot, async () => {});
  second.scope.notices.push(
    `The Human Protein Atlas moved to release ${release.snapshot.release.version} during this call, so everything here was read again from it.`,
  );
  const answer = await run(second.scope);
  ctx.signal.throwIfAborted();
  accept(second, release);
  return answer;
}

/** One run of a call, with what it wants written if its answer is the one given. */
interface Attempt {
  readonly scope: RequestScope;
  readonly writes: readonly (() => void)[];
}

function createAttempt(
  ctx: Context,
  budget: CallBudget,
  snapshot: Snapshot,
  confirmRelease: RequestScope['confirmRelease'],
): Attempt {
  const writes: (() => void)[] = [];
  return {
    writes,
    scope: {
      atEnd: (write) => void writes.push(write),
      budget,
      confirmRelease,
      ctx,
      notices: [],
      release: snapshot.release,
      snapshot,
    },
  };
}

/** @param hasAsked The call has already started a check of its own. */
function confirmWith(
  release: ReleaseInUse,
  { signal }: CallBudget,
  hasAsked: boolean,
): RequestScope['confirmRelease'] {
  const { snapshot } = release;
  let mayAsk = !hasAsked;
  return async () => {
    if (mayAsk && !release.isHeld) release.startCheck();
    mayAsk = false;
    if (release.check) await waitFor(release.check, signal);
    if (release.snapshot !== snapshot) {
      throw new ReleaseChanged('The Human Protein Atlas published a new release during this call.');
    }
  };
}

/** An answer that is ready goes out when the time ends, with a notice that the check hasn't. */
async function waitUnlessTimeIsUp(
  check: Promise<void>,
  budget: CallBudget,
  caller: AbortSignal,
): Promise<void> {
  try {
    await waitFor(check, budget.signal);
  } catch {
    caller.throwIfAborted();
  }
}

function accept({ scope, writes }: Attempt, release: ReleaseInUse): void {
  const doubt = release.describeDoubt();
  if (doubt) scope.notices.push(doubt);
  scope.ctx.enrich({ release: `${scope.release.version}, ${scope.release.date}` });
  for (const write of writes) write();
}
