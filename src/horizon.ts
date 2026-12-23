import { filterActivity, normalizeOperation, type HorizonOperation } from "./activity.js";
import { HORIZON_URLS, type AccountActivityRecord, type ActivityRecord, type FetchActivityOptions } from "./types.js";
import type { AccountBalance } from "./summary.js";
import { assertValidAccountAddress } from "./validate.js";

interface HorizonPage {
  _embedded?: { records?: HorizonOperation[] };
  _links?: { next?: { href?: string } };
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function retryDelayMs(response: Response, attempt: number): number {
  const retryAfter = response.headers.get("retry-after");
  if (retryAfter) {
    const seconds = Number(retryAfter);
    if (Number.isFinite(seconds) && seconds >= 0) return Math.min(seconds * 1000, 60_000);
    const dateMs = Date.parse(retryAfter);
    if (!Number.isNaN(dateMs)) return Math.max(0, Math.min(dateMs - Date.now(), 60_000));
  }
  return Math.min(500 * 2 ** attempt, 30_000);
}

async function fetchJson<T>(
  url: string,
  fetchFn: typeof fetch,
  sleepFn: (ms: number) => Promise<void>,
  maxRetries: number,
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    let response: Response;
    try {
      response = await fetchFn(url, { headers: { accept: "application/hal+json" } });
    } catch (cause) {
      if (attempt >= maxRetries) {
        throw new Error(`Could not reach Horizon at ${url}: ${(cause as Error).message}`, { cause });
      }
      await sleepFn(Math.min(500 * 2 ** attempt, 30_000));
      continue;
    }

    if (response.ok) return (await response.json()) as T;

    if (response.status === 404) {
      throw new Error(
        "Account not found on this Horizon server (HTTP 404). Check the address and network — " +
          "the account may not be funded yet, or it may exist on a different network.",
      );
    }
    const retryable = response.status === 429 || response.status >= 500;
    if (retryable && attempt < maxRetries) {
      await sleepFn(retryDelayMs(response, attempt));
      continue;
    }
    const body = await response.text().catch(() => "");
    throw new Error(
      `Horizon request failed: HTTP ${response.status} ${response.statusText}` +
        (body ? ` — ${body.slice(0, 300)}` : ""),
    );
  }
}

/**
 * Fetch account activity from Horizon, following `_links.next` pagination
 * until `maxRecords` matching records are collected or history is exhausted.
 * Read-only: only the public account address is used.
 */
export async function fetchActivity(options: FetchActivityOptions): Promise<ActivityRecord[]> {
  assertValidAccountAddress(options.account);
  const maxRecords = options.maxRecords ?? 1000;
  if (!Number.isInteger(maxRecords) || maxRecords < 1) {
    throw new Error(`maxRecords must be a positive integer, got ${options.maxRecords}.`);
  }
  const pageSize = Math.min(Math.max(options.pageSize ?? 200, 1), 200);
  const maxRetries = options.maxRetries ?? 3;
  const fetchFn = options.fetchFn ?? fetch;
  const sleepFn = options.sleepFn ?? sleep;
  const base = (options.horizonUrl ?? HORIZON_URLS[options.network ?? "mainnet"]).replace(/\/+$/, "");
  const order = options.order ?? "desc";

  let url: string | null =
    `${base}/accounts/${encodeURIComponent(options.account)}/operations` +
    `?limit=${pageSize}&order=${order}&include_failed=false`;

  const results: ActivityRecord[] = [];
  const seenUrls = new Set<string>();

  while (url && results.length < maxRecords) {
    if (seenUrls.has(url)) break; // defensive: Horizon should never loop, but never hang
    seenUrls.add(url);
    const page: HorizonPage = await fetchJson<HorizonPage>(url, fetchFn, sleepFn, maxRetries);
    const records = page._embedded?.records ?? [];
    if (records.length === 0) break;

    const normalized = records.map((op) => normalizeOperation(op, options.account));
    for (const record of filterActivity(normalized, options.filter)) {
      if (results.length >= maxRecords) break;
      results.push(record);
    }

    const next = page._links?.next?.href;
    url = next && next !== url ? next : null;
  }
  return results;
}

export interface FetchBalancesOptions {
  account: string;
  network?: FetchActivityOptions["network"];
  horizonUrl?: string;
  maxRetries?: number;
  fetchFn?: typeof fetch;
  sleepFn?: (ms: number) => Promise<void>;
}

interface HorizonAccount {
  balances?: Array<{
    asset_type: string;
    asset_code?: string;
    asset_issuer?: string;
    balance: string;
    limit?: string;
    buying_liabilities?: string;
    selling_liabilities?: string;
    is_authorized?: boolean;
  }>;
}

/** Fetch current balances for an account from Horizon. Read-only. */
export async function fetchBalances(options: FetchBalancesOptions): Promise<AccountBalance[]> {
  assertValidAccountAddress(options.account);
  const base = (options.horizonUrl ?? HORIZON_URLS[options.network ?? "mainnet"]).replace(/\/+$/, "");
  const account = await fetchJson<HorizonAccount>(
    `${base}/accounts/${encodeURIComponent(options.account)}`,
    options.fetchFn ?? fetch,
    options.sleepFn ?? sleep,
    options.maxRetries ?? 3,
  );
  return (account.balances ?? []).map((b) => ({
    asset: b.asset_type === "native" ? "XLM" : b.asset_code ?? b.asset_type,
    assetIssuer: b.asset_type === "native" ? null : b.asset_issuer ?? null,
    balance: b.balance,
    limit: b.limit ?? null,
    buyingLiabilities: b.buying_liabilities ?? null,
    sellingLiabilities: b.selling_liabilities ?? null,
    authorized: b.is_authorized ?? null,
  }));
}

export interface MultiAccountResult {
  records: AccountActivityRecord[];
  errors: Array<{ account: string; message: string }>;
}

/**
 * Fetch activity for several accounts and merge it, tagging each record with
 * its account. A failing account is reported in `errors` without discarding
 * the other accounts' data. Records are deduped per account + operation id
 * and sorted chronologically (desc by default, matching fetchActivity).
 */
export async function fetchMultiAccountActivity(
  accounts: string[],
  options: Omit<FetchActivityOptions, "account"> = {},
): Promise<MultiAccountResult> {
  const uniqueAccounts = [...new Set(accounts)];
  for (const account of uniqueAccounts) assertValidAccountAddress(account);
  const settled = await Promise.allSettled(
    uniqueAccounts.map(async (account) => {
      const records = await fetchActivity({ ...options, account });
      return records.map((r): AccountActivityRecord => ({ ...r, account }));
    }),
  );
  const records: AccountActivityRecord[] = [];
  const errors: MultiAccountResult["errors"] = [];
  const seen = new Set<string>();
  settled.forEach((result, i) => {
    if (result.status === "rejected") {
      errors.push({ account: uniqueAccounts[i], message: (result.reason as Error).message });
      return;
    }
    for (const record of result.value) {
      const key = `${record.account}:${record.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      records.push(record);
    }
  });
  const direction = options.order === "asc" ? 1 : -1;
  records.sort((a, b) => direction * (Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.id.localeCompare(b.id)));
  return { records, errors };
}
