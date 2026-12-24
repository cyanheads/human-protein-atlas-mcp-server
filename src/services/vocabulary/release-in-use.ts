/**
 * @fileoverview The release this process works with, and the check with HPA that
 * can replace it. There is one check, and one build, at a time.
 * @module services/vocabulary/release-in-use
 */

import {
  logger,
  type RequestContext,
  requestContextService,
  runDetached,
  withExtra,
} from '@cyanheads/mcp-ts-core/utils';
import { startBudget } from '@/services/atlas/call-budget.js';
import { shuttingDown } from '@/services/atlas/failures.js';
import { readRelease, releaseKey, sameRelease } from './release-id.js';
import { decodeSnapshot, encodeSnapshot } from './snapshot.js';
import { buildSnapshot, extractBundledFieldSlots } from './snapshot-builder.js';
import { fetchHomePage, fetchTables } from './snapshot-sources.js';
import { saveSnapshot } from './snapshot-store.js';
import type { ReleaseId, Snapshot } from './types.js';

const MINUTE_MS = 60_000;
/** How long an answer from HPA counts. */
const CHECK_EVERY_MS = 10 * MINUTE_MS;
/** Wait before the next check, after one that failed. */
const CHECK_RETRY_MS = MINUTE_MS;
/** The same after a build that failed: it costs 7 MB. */
const BUILD_RETRY_MS = 5 * MINUTE_MS;

/** For one check, its retries included. */
const CHECK_BUDGET_MS = 10_000;
const BUILD_BUDGET_MS = 120_000;

/** Holds the snapshot in use, and replaces it. `release.ts` opens one per process. */
export class ReleaseInUse {
  #snapshot: Snapshot;
  /** When HPA last said which release it serves. */
  #checkedAt: number | undefined;
  /** When it last named the release in use. */
  #confirmedAt: number | undefined;
  /** What it named, which differs from the release in use until a build succeeds. */
  #served: ReleaseId | undefined;
  /** Set by a failed check or build: nothing is asked before. */
  #retryAt: number | undefined;

  #check: Promise<void> | undefined;
  #building = false;
  #saving: Promise<void> | undefined;
  readonly #closing = new AbortController();

  constructor(snapshot: Snapshot) {
    this.#snapshot = snapshot;
  }

  get snapshot(): Snapshot {
    return this.#snapshot;
  }

  get checkedAt(): number | undefined {
    return this.#checkedAt;
  }

  /**
   * The check under way, with the build it led to. It never rejects: what came of
   * it is in `snapshot` and `describeDoubt`.
   */
  get check(): Promise<void> | undefined {
    return this.#check;
  }

  /**
   * The same check, when a new call has to wait for it before it starts: no release
   * was ever confirmed, or a newer one is already known.
   */
  get checkToWaitFor(): Promise<void> | undefined {
    return this.#building || this.#checkedAt === undefined ? this.#check : undefined;
  }

  /** Whether the last answer is too old. */
  get isCheckDue(): boolean {
    if (this.#retryAt !== undefined) return !this.isHeld;
    return this.#checkedAt === undefined || Date.now() - this.#checkedAt > CHECK_EVERY_MS;
  }

  /** Whether a failure is so recent that HPA isn't asked again yet. */
  get isHeld(): boolean {
    return this.#retryAt !== undefined && Date.now() < this.#retryAt;
  }

  /**
   * Asks HPA which release it serves, and builds that one's snapshot when it is
   * another. Does nothing while a check is under way. It has budgets of its own,
   * so it goes on when the caller leaves.
   */
  startCheck(): void {
    if (this.#check || this.#closing.signal.aborted) return;
    // Not the caller's own context or trace: others wait for the same check.
    const context = requestContextService.createRequestContext({ operation: 'checkRelease' });
    this.#check = runDetached(() => this.#refresh(context)).finally(() => {
      this.#check = undefined;
      this.#building = false;
    });
  }

  async #refresh(context: RequestContext): Promise<void> {
    let homeHtml: string;
    let served: ReleaseId;
    try {
      using budget = startBudget(this.#closing.signal, CHECK_BUDGET_MS);
      homeHtml = await fetchHomePage(budget, context);
      served = readRelease(homeHtml);
    } catch (error) {
      this.#fail('The release HPA serves could not be checked.', error, CHECK_RETRY_MS, context);
      return;
    }

    this.#checkedAt = Date.now();
    this.#served = served;
    if (sameRelease(served, this.#snapshot.release)) {
      this.#confirm();
      return;
    }

    this.#building = true;
    const about = withExtra(context, { release: releaseKey(served) });
    try {
      this.#snapshot = await this.#build(homeHtml, about);
      this.#confirm();
      logger.notice('Moved to another release of the Human Protein Atlas.', about);
    } catch (error) {
      this.#fail('The names of a new release could not be read.', error, BUILD_RETRY_MS, about);
    }
  }

  #confirm(): void {
    this.#confirmedAt = this.#checkedAt;
    this.#retryAt = undefined;
  }

  #fail(what: string, error: unknown, waitMs: number, context: RequestContext): void {
    if (this.#closing.signal.aborted) return;
    this.#retryAt = Date.now() + waitMs;
    const cause = error instanceof Error ? error : new Error(String(error));
    logger.error(what, cause, context);
  }

  async #build(homeHtml: string, context: RequestContext): Promise<Snapshot> {
    using budget = startBudget(this.#closing.signal, BUILD_BUDGET_MS);
    const {
      dependentOptionsRelease,
      fields,
      multiplexRelease: release,
      multiplexTissues: tissues,
    } = this.#snapshot;
    const tables = await fetchTables(budget, context);
    budget.signal.throwIfAborted();
    const built = buildSnapshot({
      homeHtml,
      ...tables,
      multiplex: { release, tissues },
      dependentOptions: {
        release: dependentOptionsRelease,
        slots: extractBundledFieldSlots(fields),
      },
    });
    const stored = encodeSnapshot(built);
    // The names in `built` are slices of the 45 MB table and would keep all of it.
    const snapshot = await decodeSnapshot(stored, 'refreshed');
    // Nobody waits for the disk, except `close`.
    this.#saving = saveSnapshot(snapshot.release, stored, context);
    return snapshot;
  }

  /**
   * What to tell a caller whose answer rests on a release that HPA didn't confirm:
   * the last check or build failed, or hasn't ended in the time of the call.
   */
  describeDoubt(): string | undefined {
    const { release } = this.#snapshot;
    const known = `This answer uses release ${release.version}, ${
      this.#confirmedAt === undefined
        ? 'not confirmed since this server started'
        : `last confirmed ${asMinute(this.#confirmedAt)}`
    }.`;
    if (this.#served && !sameRelease(this.#served, release)) {
      const minutes = Math.ceil(((this.#retryAt ?? 0) - Date.now()) / MINUTE_MS);
      const wait = minutes > 1 ? `${minutes} minutes` : 'a minute';
      return `The Human Protein Atlas now serves release ${this.#served.version}, whose names this server could not read yet. ${known} Names that changed can be missing. Repeat the call in ${wait}.`;
    }
    const isUnanswered =
      this.#retryAt !== undefined || (this.#check !== undefined && this.isCheckDue);
    return isUnanswered
      ? `The Human Protein Atlas did not say which release it serves now. ${known}`
      : undefined;
  }

  /** Stops a check or build, and waits until both and the saving of a snapshot have ended. */
  async close(): Promise<void> {
    this.#closing.abort(shuttingDown());
    await this.#check;
    await this.#saving;
  }
}

/** Such as `2026-12-23 14:05 UTC`. */
const asMinute = (time: number): string =>
  `${new Date(time).toISOString().slice(0, 16).replace('T', ' ')} UTC`;
