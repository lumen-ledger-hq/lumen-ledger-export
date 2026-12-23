import type { ActivityFilter, ActivityRecord, Direction } from "./types.js";

/** Raw Horizon operation record (only the fields we use). */
export interface HorizonOperation {
  id: string;
  paging_token: string;
  created_at: string;
  type: string;
  transaction_hash?: string;
  source_account?: string;
  transaction_successful?: boolean;
  // payment-like fields
  from?: string;
  to?: string;
  funder?: string;
  account?: string;
  starting_balance?: string;
  amount?: string;
  asset_type?: string;
  asset_code?: string;
  asset_issuer?: string;
  [key: string]: unknown;
}

function assetOf(op: HorizonOperation): { asset: string | null; issuer: string | null } {
  if (op.type === "create_account") return { asset: "XLM", issuer: null };
  if (!op.asset_type) return { asset: null, issuer: null };
  if (op.asset_type === "native") return { asset: "XLM", issuer: null };
  return { asset: op.asset_code ?? null, issuer: op.asset_issuer ?? null };
}

export function normalizeOperation(op: HorizonOperation, account: string): ActivityRecord {
  const sender = op.from ?? op.funder ?? null;
  const recipient = op.to ?? (op.type === "create_account" ? op.account ?? null : null);

  let direction: Direction = "unknown";
  let counterparty: string | null = null;
  if (sender && recipient) {
    if (sender === account && recipient === account) direction = "self";
    else if (recipient === account) direction = "in";
    else if (sender === account) direction = "out";
    counterparty = direction === "in" ? sender : direction === "out" ? recipient : recipient;
    if (direction === "self") counterparty = account;
  }

  const { asset, issuer } = assetOf(op);
  return {
    id: op.id,
    pagingToken: op.paging_token,
    createdAt: op.created_at,
    type: op.type,
    direction,
    counterparty,
    amount: op.amount ?? op.starting_balance ?? null,
    asset,
    assetIssuer: issuer,
    transactionHash: op.transaction_hash ?? null,
    sourceAccount: op.source_account ?? null,
    successful: op.transaction_successful ?? null,
  };
}

function parseBound(value: string, endOfDay: boolean): number {
  const bareDate = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const iso = bareDate ? `${value}T${endOfDay ? "23:59:59.999" : "00:00:00.000"}Z` : value;
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) throw new Error(`Invalid date: ${JSON.stringify(value)}. Use YYYY-MM-DD or an ISO datetime.`);
  return ms;
}

export function matchesFilter(record: ActivityRecord, filter: ActivityFilter = {}): boolean {
  const created = Date.parse(record.createdAt);
  if (filter.from && created < parseBound(filter.from, false)) return false;
  if (filter.to && created > parseBound(filter.to, true)) return false;
  if (filter.asset && (record.asset ?? "").toUpperCase() !== filter.asset.toUpperCase()) return false;
  if (filter.types?.length && !filter.types.includes(record.type)) return false;
  if (filter.direction && record.direction !== filter.direction) return false;
  return true;
}

export function filterActivity(records: ActivityRecord[], filter: ActivityFilter = {}): ActivityRecord[] {
  // Validate date bounds once up front so bad input fails fast, even with no records.
  if (filter.from) parseBound(filter.from, false);
  if (filter.to) parseBound(filter.to, true);
  return records.filter((r) => matchesFilter(r, filter));
}
