export type NetworkName = "mainnet" | "testnet";
export type Direction = "in" | "out" | "self" | "unknown";
export type OutputFormat = "csv" | "json";

export interface ActivityRecord {
  id: string;
  pagingToken: string;
  createdAt: string;
  type: string;
  direction: Direction;
  counterparty: string | null;
  amount: string | null;
  asset: string | null;
  assetIssuer: string | null;
  transactionHash: string | null;
  sourceAccount: string | null;
  successful: boolean | null;
}

export interface ActivityFilter {
  /** Inclusive ISO date/datetime lower bound. */
  from?: string;
  /** Inclusive ISO date/datetime upper bound. A bare date means end of that UTC day. */
  to?: string;
  /** Asset code, e.g. "XLM" (native) or "USDC". Case-insensitive. */
  asset?: string;
  /** Horizon operation types, e.g. ["payment", "create_account"]. */
  types?: string[];
  direction?: Direction;
}

export interface FetchActivityOptions {
  account: string;
  network?: NetworkName;
  /** Custom Horizon base URL; overrides `network`. */
  horizonUrl?: string;
  /** Maximum records to return after filtering. Default 1000. */
  maxRecords?: number;
  /** Records per Horizon page (1-200). Default 200. */
  pageSize?: number;
  order?: "asc" | "desc";
  filter?: ActivityFilter;
  /** Retries for HTTP 429 / 5xx responses. Default 3. */
  maxRetries?: number;
  /** Injectable fetch, mainly for tests. */
  fetchFn?: typeof fetch;
  /** Injectable sleep, mainly for tests. */
  sleepFn?: (ms: number) => Promise<void>;
}

export const HORIZON_URLS: Record<NetworkName, string> = {
  mainnet: "https://horizon.stellar.org",
  testnet: "https://horizon-testnet.stellar.org",
};

/** An activity record tagged with the account it was fetched for (multi-account exports). */
export interface AccountActivityRecord extends ActivityRecord {
  account: string;
}
