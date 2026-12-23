#!/usr/bin/env node
import { appendFile, writeFile } from "node:fs/promises";
import { toCsv, toCsvWithAccount, toJson } from "./export.js";
import { fetchBalances, fetchMultiAccountActivity } from "./horizon.js";
import { serveDashboard } from "./server.js";
import { LocalStore } from "./store.js";
import { summarizeActivity, summarizeByAccount } from "./summary.js";
import type { ActivityFilter, Direction, NetworkName, OutputFormat } from "./types.js";
import { assertValidAccountAddress } from "./validate.js";
import { watchAccount } from "./watch.js";

const HELP = `lumen-ledger-export — Stellar account activity platform (CLI + local web dashboard)

Usage:
  lumen-ledger-export <G...account> [more accounts...] [options]   Export activity
  lumen-ledger-export serve [--port 4173] [--host 127.0.0.1]        Web dashboard
  lumen-ledger-export watch <G...account> [--interval 15]           Watch for new activity
  lumen-ledger-export balance <G...account> [more...] [options]     Balances + period summary
  lumen-ledger-export presets list|show <id|name>|delete <id|name>  Saved export presets
  lumen-ledger-export history list|show <id>|delete <id>            Export history

Export options:
  --network <mainnet|testnet>   Horizon network (default: mainnet)
  --horizon-url <url>           Custom Horizon base URL (overrides --network)
  --format <csv|json>           Output format (default: csv)
  --output <file>               Write to file instead of stdout
  --max <n>                     Maximum records per account (default: 1000)
  --order <asc|desc>            Chronological order (default: desc)
  --from <YYYY-MM-DD>           Only activity on/after this UTC date
  --to <YYYY-MM-DD>             Only activity on/before this UTC date
  --asset <code>                Only this asset, e.g. XLM or USDC
  --type <type[,type...]>       Only these operation types, e.g. payment,create_account
  --direction <in|out|self>     Only incoming, outgoing, or self payments
  --summary                     Print in/out summary JSON instead of records
  --save-preset <name>          Save these export settings as a preset
  --record                      Record this export in local history
  --store-dir <dir>             Preset/history store dir (default: .lumen-ledger)

Watch options:
  --interval <seconds>          Poll interval (default: 15, minimum 1)
  --emit-existing               Emit existing records on the first poll too
  --output <file>               Append JSON lines to file instead of stdout

Serve options:
  --port <n>                    Port (default: 4173)
  --host <host>                 Bind host (default: 127.0.0.1, local only)

Examples:
  lumen-ledger-export serve
  lumen-ledger-export GABC... GDEF... --format csv --output activity.csv
  lumen-ledger-export GABC... --network testnet --asset USDC --direction in
  lumen-ledger-export balance GABC... --from 2026-01-01 --to 2026-01-31
  lumen-ledger-export watch GABC... --interval 10

Security: this tool is read-only. Only ever enter a public address (G...).
Never enter a secret key (S...).
`;

export type Command = "export" | "serve" | "watch" | "balance" | "presets" | "history";

export interface CliOptions {
  command: Command;
  /** First account, kept for backwards compatibility. */
  account: string;
  accounts: string[];
  /** Sub-action for presets/history: list | show | delete. */
  action?: string;
  /** Target id/name for presets/history show/delete. */
  target?: string;
  network: NetworkName;
  horizonUrl?: string;
  format: OutputFormat;
  output?: string;
  maxRecords: number;
  order: "asc" | "desc";
  filter: ActivityFilter;
  summary: boolean;
  savePreset?: string;
  record: boolean;
  storeDir: string;
  port: number;
  host: string;
  intervalSeconds: number;
  emitExisting: boolean;
}

const COMMANDS: Command[] = ["serve", "watch", "balance", "presets", "history"];

export function parseArgs(argv: string[]): CliOptions | "help" {
  const opts: CliOptions = {
    command: "export",
    account: "",
    accounts: [],
    network: "mainnet",
    format: "csv",
    maxRecords: 1000,
    order: "desc",
    filter: {},
    summary: false,
    record: false,
    storeDir: ".lumen-ledger",
    port: 4173,
    host: "127.0.0.1",
    intervalSeconds: 15,
    emitExisting: false,
  };
  const positional: string[] = [];
  let args = argv;
  if (args.length > 0 && (COMMANDS as string[]).includes(args[0])) {
    opts.command = args[0] as Command;
    args = args.slice(1);
  }

  const needValue = (flag: string, value: string | undefined): string => {
    if (value === undefined || value.startsWith("--")) throw new Error(`Option ${flag} requires a value.`);
    return value;
  };
  const positiveInt = (flag: string, value: string): number => {
    const v = Number(value);
    if (!Number.isInteger(v) || v < 1) throw new Error(`${flag} must be a positive integer.`);
    return v;
  };

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    switch (arg) {
      case "-h":
      case "--help":
        return "help";
      case "--network": {
        const v = needValue(arg, args[++i]);
        if (v !== "mainnet" && v !== "testnet") throw new Error(`--network must be mainnet or testnet, got "${v}".`);
        opts.network = v;
        break;
      }
      case "--horizon-url": opts.horizonUrl = needValue(arg, args[++i]); break;
      case "--format": {
        const v = needValue(arg, args[++i]);
        if (v !== "csv" && v !== "json") throw new Error(`--format must be csv or json, got "${v}".`);
        opts.format = v;
        break;
      }
      case "--output": opts.output = needValue(arg, args[++i]); break;
      case "--max": opts.maxRecords = positiveInt(arg, needValue(arg, args[++i])); break;
      case "--order": {
        const v = needValue(arg, args[++i]);
        if (v !== "asc" && v !== "desc") throw new Error(`--order must be asc or desc, got "${v}".`);
        opts.order = v;
        break;
      }
      case "--from": opts.filter.from = needValue(arg, args[++i]); break;
      case "--to": opts.filter.to = needValue(arg, args[++i]); break;
      case "--asset": opts.filter.asset = needValue(arg, args[++i]); break;
      case "--type":
        opts.filter.types = needValue(arg, args[++i]).split(",").map((t) => t.trim()).filter(Boolean);
        break;
      case "--direction": {
        const v = needValue(arg, args[++i]);
        if (v !== "in" && v !== "out" && v !== "self") {
          throw new Error(`--direction must be in, out, or self, got "${v}".`);
        }
        opts.filter.direction = v as Direction;
        break;
      }
      case "--summary": opts.summary = true; break;
      case "--save-preset": opts.savePreset = needValue(arg, args[++i]); break;
      case "--record": opts.record = true; break;
      case "--store-dir": opts.storeDir = needValue(arg, args[++i]); break;
      case "--port": opts.port = positiveInt(arg, needValue(arg, args[++i])); break;
      case "--host": opts.host = needValue(arg, args[++i]); break;
      case "--interval": opts.intervalSeconds = positiveInt(arg, needValue(arg, args[++i])); break;
      case "--emit-existing": opts.emitExisting = true; break;
      default:
        if (arg.startsWith("-")) throw new Error(`Unknown option: ${arg}. Run with --help for usage.`);
        positional.push(arg);
    }
  }

  if (opts.command === "serve") return opts;
  if (opts.command === "presets" || opts.command === "history") {
    const [action = "list", target] = positional;
    if (action !== "list" && action !== "show" && action !== "delete") {
      throw new Error(`${opts.command} action must be list, show, or delete, got "${action}".`);
    }
    if ((action === "show" || action === "delete") && !target) {
      throw new Error(`${opts.command} ${action} requires an id${opts.command === "presets" ? " or name" : ""}.`);
    }
    opts.action = action;
    opts.target = target;
    return opts;
  }
  if (positional.length === 0) {
    throw new Error("Expected exactly one or more Stellar account addresses (G...). Run with --help for usage.");
  }
  if (opts.command === "watch" && positional.length !== 1) {
    throw new Error("watch expects exactly one Stellar account address (G...).");
  }
  opts.accounts = positional;
  opts.account = positional[0];
  return opts;
}

async function runExport(opts: CliOptions): Promise<void> {
  for (const account of opts.accounts) assertValidAccountAddress(account);
  const { records, errors } = await fetchMultiAccountActivity(opts.accounts, {
    network: opts.network,
    horizonUrl: opts.horizonUrl,
    maxRecords: opts.maxRecords,
    order: opts.order,
    filter: opts.filter,
  });
  for (const e of errors) console.error(`Warning: ${e.account}: ${e.message}`);

  let output: string;
  if (opts.summary) {
    output = JSON.stringify(
      { summary: summarizeActivity(records), summaryByAccount: summarizeByAccount(records), errors },
      null, 2,
    ) + "\n";
  } else if (opts.format === "json") {
    output = toJson(records);
  } else {
    output = opts.accounts.length > 1 ? toCsvWithAccount(records) : toCsv(records);
  }
  if (opts.output) {
    await writeFile(opts.output, output, "utf8");
    console.error(`Wrote ${records.length} record(s) to ${opts.output}`);
  } else {
    process.stdout.write(output);
  }

  const store = new LocalStore(opts.storeDir);
  if (opts.savePreset) {
    const preset = await store.savePreset({
      name: opts.savePreset,
      accounts: opts.accounts,
      network: opts.network,
      horizonUrl: opts.horizonUrl,
      format: opts.format,
      maxRecords: opts.maxRecords,
      filter: opts.filter,
    });
    console.error(`Saved preset "${preset.name}" (${preset.id})`);
  }
  if (opts.record) {
    await store.addHistory({
      accounts: opts.accounts,
      network: opts.network,
      format: opts.format,
      recordCount: records.length,
      filter: opts.filter,
      source: "cli",
      presetName: opts.savePreset,
    });
  }
  if (errors.length > 0 && records.length === 0) process.exitCode = 1;
  else if (errors.length > 0) process.exitCode = 3; // partial failure
}

async function runBalance(opts: CliOptions): Promise<void> {
  for (const account of opts.accounts) assertValidAccountAddress(account);
  const { records, errors } = await fetchMultiAccountActivity(opts.accounts, {
    network: opts.network,
    horizonUrl: opts.horizonUrl,
    maxRecords: opts.maxRecords,
    order: opts.order,
    filter: opts.filter,
  });
  const balances: Record<string, unknown> = {};
  for (const account of opts.accounts) {
    try {
      balances[account] = await fetchBalances({ account, network: opts.network, horizonUrl: opts.horizonUrl });
    } catch (error) {
      errors.push({ account, message: (error as Error).message });
      balances[account] = [];
    }
  }
  const output = JSON.stringify(
    {
      period: { from: opts.filter.from ?? null, to: opts.filter.to ?? null },
      balances,
      summary: summarizeActivity(records),
      summaryByAccount: summarizeByAccount(records),
      errors,
    },
    null, 2,
  ) + "\n";
  if (opts.output) await writeFile(opts.output, output, "utf8");
  else process.stdout.write(output);
  if (errors.length > 0) process.exitCode = records.length === 0 ? 1 : 3;
}

async function runWatch(opts: CliOptions): Promise<void> {
  assertValidAccountAddress(opts.account);
  const controller = new AbortController();
  const onSigint = () => controller.abort();
  process.once("SIGINT", onSigint);
  console.error(
    `Watching ${opts.account} on ${opts.network} every ${opts.intervalSeconds}s. Ctrl-C to stop.`,
  );
  try {
    const result = await watchAccount({
      account: opts.account,
      network: opts.network,
      horizonUrl: opts.horizonUrl,
      filter: opts.filter,
      intervalMs: opts.intervalSeconds * 1000,
      emitExisting: opts.emitExisting,
      signal: controller.signal,
      onRecord: async (record) => {
        const line = JSON.stringify(record) + "\n";
        if (opts.output) await appendFile(opts.output, line, "utf8");
        else process.stdout.write(line);
      },
      onError: (error, consecutive) =>
        console.error(`Watch poll failed (${consecutive} in a row, backing off): ${error.message}`),
    });
    console.error(`Stopped. Polls: ${result.polls}, new records: ${result.emitted}, errors: ${result.errors}.`);
  } finally {
    process.removeListener("SIGINT", onSigint);
  }
}

async function runStoreCommand(opts: CliOptions): Promise<void> {
  const store = new LocalStore(opts.storeDir);
  if (opts.command === "presets") {
    if (opts.action === "list") {
      process.stdout.write(JSON.stringify(await store.listPresets(), null, 2) + "\n");
    } else if (opts.action === "show") {
      const preset = await store.getPreset(opts.target!);
      if (!preset) throw new Error(`Preset not found: ${opts.target}`);
      process.stdout.write(JSON.stringify(preset, null, 2) + "\n");
    } else {
      if (!(await store.deletePreset(opts.target!))) throw new Error(`Preset not found: ${opts.target}`);
      console.error(`Deleted preset ${opts.target}`);
    }
    return;
  }
  if (opts.action === "list") {
    process.stdout.write(JSON.stringify(await store.listHistory(), null, 2) + "\n");
  } else if (opts.action === "show") {
    const entry = await store.getHistory(opts.target!);
    if (!entry) throw new Error(`History entry not found: ${opts.target}`);
    process.stdout.write(JSON.stringify(entry, null, 2) + "\n");
  } else {
    if (!(await store.deleteHistory(opts.target!))) throw new Error(`History entry not found: ${opts.target}`);
    console.error(`Deleted history entry ${opts.target}`);
  }
}

async function main(): Promise<void> {
  let parsed: CliOptions | "help";
  try {
    parsed = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(`Error: ${(error as Error).message}`);
    process.exitCode = 2;
    return;
  }
  if (parsed === "help") {
    process.stdout.write(HELP);
    return;
  }
  try {
    switch (parsed.command) {
      case "serve": {
        const { url } = await serveDashboard({ port: parsed.port, host: parsed.host, storeDir: parsed.storeDir });
        console.error(`lumen-ledger-export dashboard at ${url} (Ctrl-C to stop)`);
        await new Promise<void>((resolve) => process.once("SIGINT", () => resolve()));
        break;
      }
      case "watch": await runWatch(parsed); break;
      case "balance": await runBalance(parsed); break;
      case "presets":
      case "history": await runStoreCommand(parsed); break;
      default: await runExport(parsed);
    }
  } catch (error) {
    console.error(`Error: ${(error as Error).message}`);
    process.exitCode = 1;
  }
}

// Only run when executed directly, not when imported by tests.
if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  await main();
}
