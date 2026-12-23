import { fetchActivity } from "./horizon.js";
import type { ActivityRecord, FetchActivityOptions } from "./types.js";
import { assertValidAccountAddress } from "./validate.js";

export interface WatchOptions extends Omit<FetchActivityOptions, "account" | "order" | "maxRecords"> {
  account: string;
  /** Poll interval in milliseconds. Default 15000. Minimum 1000. */
  intervalMs?: number;
  /** Records fetched per poll. Default 50. */
  pageSize?: number;
  /** Emit records that already exist on the first poll. Default false (baseline only). */
  emitExisting?: boolean;
  /** Stop after this many polls (mainly for tests/automation). Default: run until aborted. */
  maxPolls?: number;
  /** Called for each newly seen record, oldest first within a poll. */
  onRecord: (record: ActivityRecord) => void | Promise<void>;
  /** Called on poll errors; watching continues with backoff. */
  onError?: (error: Error, consecutiveErrors: number) => void;
  signal?: AbortSignal;
  /** Injectable activity fetcher, mainly for tests. */
  fetchActivityFn?: (options: FetchActivityOptions) => Promise<ActivityRecord[]>;
}

export interface WatchResult {
  polls: number;
  emitted: number;
  errors: number;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Poll Horizon for new operations on an account and emit each new record
 * once (deduped by operation id). The first poll establishes a baseline and
 * emits nothing unless `emitExisting` is set. Errors back off exponentially
 * (capped at 5 minutes) and never crash the watcher. Stop via AbortSignal
 * (the CLI wires this to Ctrl-C) or `maxPolls`.
 */
export async function watchAccount(options: WatchOptions): Promise<WatchResult> {
  assertValidAccountAddress(options.account);
  const intervalMs = Math.max(1000, options.intervalMs ?? 15_000);
  const fetchFn = options.fetchActivityFn ?? fetchActivity;
  const sleepFn = options.sleepFn ?? sleep;
  const seen = new Set<string>();
  let polls = 0;
  let emitted = 0;
  let errors = 0;
  let consecutiveErrors = 0;
  let firstPoll = true;

  while (!options.signal?.aborted) {
    if (options.maxPolls !== undefined && polls >= options.maxPolls) break;
    polls++;
    try {
      const records = await fetchFn({
        account: options.account,
        network: options.network,
        horizonUrl: options.horizonUrl,
        maxRecords: options.pageSize ?? 50,
        order: "desc",
        filter: options.filter,
        maxRetries: options.maxRetries,
        fetchFn: options.fetchFn,
        sleepFn: options.sleepFn,
      });
      consecutiveErrors = 0;
      const fresh = records.filter((r) => !seen.has(r.id));
      for (const record of records) seen.add(record.id);
      // Bound memory: keep only the most recent ids.
      if (seen.size > 5000) {
        const keep = new Set(records.map((r) => r.id));
        for (const id of seen) if (!keep.has(id)) seen.delete(id);
      }
      if (!firstPoll || options.emitExisting) {
        for (const record of [...fresh].reverse()) {
          await options.onRecord(record);
          emitted++;
        }
      }
      firstPoll = false;
    } catch (error) {
      errors++;
      consecutiveErrors++;
      options.onError?.(error as Error, consecutiveErrors);
      if (options.maxPolls !== undefined && polls >= options.maxPolls) break;
      const backoff = Math.min(intervalMs * 2 ** consecutiveErrors, 300_000);
      await sleepFn(backoff);
      continue;
    }
    if (options.maxPolls !== undefined && polls >= options.maxPolls) break;
    if (options.signal?.aborted) break;
    await sleepFn(intervalMs);
  }
  return { polls, emitted, errors };
}
