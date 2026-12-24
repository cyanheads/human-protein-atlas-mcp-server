/**
 * @fileoverview Runs work that waits on timers under Vitest's faked clock.
 * @module tests/helpers/clock
 */

import { vi } from 'vitest';

/** Kept from before the clock is faked. */
const nextTurn = globalThis.setImmediate;

/** Lets everything run that waits for no timer: promises, and streams of a faked response. */
export async function flush(): Promise<void> {
  for (let turn = 0; turn < 3; turn += 1) await new Promise<void>((resolve) => nextTurn(resolve));
}

/**
 * Gives real work, such as reading a file, the turns it needs until something is so.
 * The clock stands still. What never comes true ends with the test's own time.
 */
export async function until(isSo: () => boolean): Promise<void> {
  while (!isSo()) await new Promise<void>((resolve) => nextTurn(resolve));
}

/**
 * Moves the clock from timer to timer until the work is done. Nothing really
 * waits, so the times of requests are exact.
 *
 * Only for work on timers and faked requests. Reading a file takes real time,
 * which the clock would run ahead of: do it before.
 *
 * @throws whatever the work rejects with, or an error when it waits for something
 *   no timer brings.
 */
export async function settle<T>(work: Promise<T>): Promise<T> {
  let isDone = false;
  const finish = () => {
    isDone = true;
  };
  work.then(finish, finish);
  for (await flush(); !isDone; await flush()) {
    if (vi.getTimerCount() === 0) throw new Error('The work waits for something no timer brings.');
    await vi.advanceTimersToNextTimerAsync();
  }
  return await work;
}

/** The error the work rejects with. */
export async function settleError(work: Promise<unknown>): Promise<unknown> {
  let value: unknown;
  try {
    value = await settle(work);
  } catch (error) {
    return error;
  }
  throw new Error('The work was expected to fail.', { cause: value });
}
