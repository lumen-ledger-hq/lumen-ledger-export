import type { AccountActivityRecord, ActivityRecord } from "./types.js";

export const CSV_COLUMNS: (keyof ActivityRecord)[] = [
  "createdAt",
  "type",
  "direction",
  "amount",
  "asset",
  "assetIssuer",
  "counterparty",
  "sourceAccount",
  "transactionHash",
  "id",
  "pagingToken",
  "successful",
];

/** Escape one CSV field per RFC 4180. */
export function escapeCsvField(value: unknown): string {
  if (value === null || value === undefined) return "";
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(records: ActivityRecord[]): string {
  const lines = [CSV_COLUMNS.join(",")];
  for (const record of records) {
    lines.push(CSV_COLUMNS.map((col) => escapeCsvField(record[col])).join(","));
  }
  return lines.join("\r\n") + "\r\n";
}

export function toJson(records: ActivityRecord[]): string {
  return JSON.stringify(records, null, 2) + "\n";
}

/** CSV for multi-account records: leading `account` column, then the standard columns. */
export function toCsvWithAccount(records: AccountActivityRecord[]): string {
  const columns = ["account", ...CSV_COLUMNS] as const;
  const lines = [columns.join(",")];
  for (const record of records) {
    lines.push(columns.map((col) => escapeCsvField(record[col as keyof AccountActivityRecord])).join(","));
  }
  return lines.join("\r\n") + "\r\n";
}
