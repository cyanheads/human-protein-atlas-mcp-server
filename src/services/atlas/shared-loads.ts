/**
 * @fileoverview Loads in flight, shared by the callers that asked for the same thing.
 * @module services/atlas/shared-loads
 */

import { CALL_BUDGET_MS, type CallBudget, startBudget, waitFor } from './call-budget.js';
import { abortReason } from './failures.js';

/** For a load that finishes whoever leaves, so that a repeated call finds the result. */
const LASTING_BUDGET_MS = 120_000;

interface SharedLoad {
  /** Its own time, which says nothing about the time a caller has left. */
  readonly budget: CallBudget;
  readonly controller: AbortController;
  /** Runs to the end of its own budget even when nobody waits any more, one at a time. */
  readonly lasting: boolean;
  readonly result: Promise<unknown>;
  waiting: number;
}

const inFlight = new Map<string, SharedLoad>();

/**
 * Joins the load running under a key, or starts it. The load has a budget of its
 * own. A caller that leaves doesn't stop it for the others: the last one to leave
 * does, unless it is lasting and no other load goes on without a caller. When the
 * load ends before the time of a caller who joined it, it is started again.
 *
 * @param key Stands for one type of result: callers sharing it get the same value.
 * @param signal The caller's budget, which bounds this caller's wait alone.
 */
export async function shareLoad<T>(
  key: string,
  signal: AbortSignal,
  start: (budget: CallBudget) => Promise<T>,
  lasting: boolean,
): Promise<T> {
  while (!signal.aborted) {
    const running = inFlight.get(key);
    const load = running ?? begin(key, start, lasting);
    try {
      return (await join(key, load, signal)) as T;
    } catch (error) {
      if (!running || !isSpent(running)) throw error;
    }
  }
  throw abortReason(signal);
}

/** Stops every load, lasting ones included. Whoever waits on one gets `reason`. */
export function abortSharedLoads(reason: Error): void {
  for (const { controller } of inFlight.values()) controller.abort(reason);
  inFlight.clear();
}

function begin(
  key: string,
  start: (budget: CallBudget) => Promise<unknown>,
  lasting: boolean,
): SharedLoad {
  const controller = new AbortController();
  const budget = startBudget(controller.signal, lasting ? LASTING_BUDGET_MS : CALL_BUDGET_MS);
  const run = async () => {
    try {
      return await start(budget);
    } finally {
      budget[Symbol.dispose]();
    }
  };
  const load: SharedLoad = { budget, controller, lasting, result: run(), waiting: 0 };
  inFlight.set(key, load);
  const forget = () => {
    if (inFlight.get(key) === load) inFlight.delete(key);
  };
  load.result.then(forget, forget);
  return load;
}

async function join(key: string, load: SharedLoad, signal: AbortSignal): Promise<unknown> {
  load.waiting += 1;
  try {
    return await waitFor(load.result, signal);
  } finally {
    load.waiting -= 1;
    const isLeft = load.waiting === 0 && inFlight.get(key) === load;
    if (isLeft && !(load.lasting && isOnlyOneLeft(load))) {
      inFlight.delete(key);
      load.controller.abort(new DOMException('Nobody waits for this load any more.', 'AbortError'));
    }
  }
}

/** Whether a load ended because its time ran out, and not because it was stopped. */
const isSpent = ({ budget, controller }: SharedLoad): boolean =>
  budget.signal.aborted && !controller.signal.aborted;

/** Whether every other load still has a caller. */
const isOnlyOneLeft = (load: SharedLoad): boolean =>
  inFlight.values().every((other) => other === load || other.waiting > 0);
