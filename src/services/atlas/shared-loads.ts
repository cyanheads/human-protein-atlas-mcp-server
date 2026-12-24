/**
 * @fileoverview Loads in flight, shared by the callers that asked for the same thing.
 * @module services/atlas/shared-loads
 */

import { CALL_BUDGET_MS, type CallBudget, startBudget, waitFor } from './call-budget.js';
import { abortReason } from './failures.js';

/** For a load that finishes whoever leaves, so that a repeated call finds the result. */
const LASTING_BUDGET_MS = 120_000;

interface SharedLoad {
  readonly controller: AbortController;
  /** Runs to the end of its own budget even when nobody waits any more. */
  readonly lasting: boolean;
  readonly result: Promise<unknown>;
  waiting: number;
}

const inFlight = new Map<string, SharedLoad>();

/**
 * Joins the load running under a key, or starts it. The load has a budget of its
 * own. A caller that leaves doesn't stop it for the others: the last one to leave
 * does, unless it is lasting.
 *
 * @param key Stands for one type of result: callers sharing it get the same value.
 * @param signal The caller's budget, which bounds this caller's wait alone.
 */
export function shareLoad<T>(
  key: string,
  signal: AbortSignal,
  start: (budget: CallBudget) => Promise<T>,
  lasting: boolean,
): Promise<T> {
  if (signal.aborted) return Promise.reject(abortReason(signal));
  const load = inFlight.get(key) ?? begin(key, start, lasting);
  return join(key, load, signal) as Promise<T>;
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
  const run = async () => {
    using budget = startBudget(controller.signal, lasting ? LASTING_BUDGET_MS : CALL_BUDGET_MS);
    return await start(budget);
  };
  const load: SharedLoad = { controller, lasting, result: run(), waiting: 0 };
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
    if (load.waiting === 0 && !load.lasting && inFlight.get(key) === load) {
      inFlight.delete(key);
      load.controller.abort(new DOMException('Nobody waits for this load any more.', 'AbortError'));
    }
  }
}
