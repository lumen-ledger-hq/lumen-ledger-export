import type { ActivityRecord } from "./types.js";

export interface AssetSummary {
  asset: string;
  assetIssuer: string | null;
  incoming: string;
  outgoing: string;
  self: string;
  net: string;
  count: number;
}

export interface ActivitySummary {
  recordCount: number;
  transactionCount: number;
  /** Horizon operations do not carry the transaction fee; null = unavailable. */
  totalFees: string | null;
  byAsset: AssetSummary[];
  byType: Record<string, number>;
  byDirection: Record<string, number>;
}

export interface AccountBalance {
  asset: string;
  assetIssuer: string | null;
  balance: string;
  limit: string | null;
  buyingLiabilities: string | null;
  sellingLiabilities: string | null;
  authorized: boolean | null;
}

const SCALE = 10_000_000n; // Stellar amounts have 7 decimal places.

/** Parse a decimal string into a BigInt scaled by 1e7. Returns null if invalid. */
export function parseDecimal(value: string | null | undefined): bigint | null {
  if (value === null || value === undefined) return null;
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(value.trim());
  if (!match) return null;
  const [, sign, whole, frac = ""] = match;
  const scaledFrac = (frac + "0000000").slice(0, 7);
  // Round half-up if more than 7 decimal places were supplied.
  let scaled = BigInt(whole) * SCALE + BigInt(scaledFrac || "0");
  if (frac.length > 7 && frac[7] >= "5") scaled += 1n;
  return sign === "-" ? -scaled : scaled;
}

/** Format a 1e7-scaled BigInt as a decimal string, trimming trailing zeros. */
export function formatDecimal(scaled: bigint): string {
  const negative = scaled < 0n;
  const abs = negative ? -scaled : scaled;
  const whole = abs / SCALE;
  const frac = (abs % SCALE).toString().padStart(7, "0").replace(/0+$/, "");
  return `${negative ? "-" : ""}${whole.toString()}${frac ? `.${frac}` : ""}`;
}

export function addDecimals(a: string, b: string): string {
  return formatDecimal((parseDecimal(a) ?? 0n) + (parseDecimal(b) ?? 0n));
}

/**
 * Aggregate activity records into per-asset in/out/net totals using
 * decimal-safe BigInt arithmetic (no float rounding).
 */
export function summarizeActivity(records: ActivityRecord[]): ActivitySummary {
  const assets = new Map<string, { issuer: string | null; in: bigint; out: bigint; self: bigint; count: number }>();
  const byType: Record<string, number> = {};
  const byDirection: Record<string, number> = {};
  const hashes = new Set<string>();

  for (const record of records) {
    byType[record.type] = (byType[record.type] ?? 0) + 1;
    byDirection[record.direction] = (byDirection[record.direction] ?? 0) + 1;
    if (record.transactionHash) hashes.add(record.transactionHash);
    if (!record.asset) continue;
    const key = `${record.asset}:${record.assetIssuer ?? ""}`;
    let entry = assets.get(key);
    if (!entry) {
      entry = { issuer: record.assetIssuer, in: 0n, out: 0n, self: 0n, count: 0 };
      assets.set(key, entry);
    }
    entry.count++;
    const amount = parseDecimal(record.amount) ?? 0n;
    if (record.direction === "in") entry.in += amount;
    else if (record.direction === "out") entry.out += amount;
    else if (record.direction === "self") entry.self += amount;
  }

  const byAsset: AssetSummary[] = [...assets.entries()]
    .map(([key, e]) => ({
      asset: key.split(":")[0],
      assetIssuer: e.issuer,
      incoming: formatDecimal(e.in),
      outgoing: formatDecimal(e.out),
      self: formatDecimal(e.self),
      net: formatDecimal(e.in - e.out),
      count: e.count,
    }))
    .sort((a, b) => a.asset.localeCompare(b.asset));

  return {
    recordCount: records.length,
    transactionCount: hashes.size,
    totalFees: null,
    byAsset,
    byType,
    byDirection,
  };
}

export function summarizeByAccount<T extends ActivityRecord & { account: string }>(
  records: T[],
): Record<string, ActivitySummary> {
  const grouped = new Map<string, T[]>();
  for (const record of records) {
    const list = grouped.get(record.account) ?? [];
    list.push(record);
    grouped.set(record.account, list);
  }
  return Object.fromEntries([...grouped.entries()].map(([account, list]) => [account, summarizeActivity(list)]));
}
