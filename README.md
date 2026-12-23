# lumen-ledger-export

A local-first Stellar account activity **platform** — CLI, web dashboard,
watch mode, saved export presets, and CSV/JSON export — for developers,
accountants, and anyone who needs a clean record of what moved through a
Stellar account.

**Read-only by design.** It only ever uses a public account address (`G...`).
It never asks for, accepts, or needs a secret key (`S...`), and it explicitly
rejects secret keys if you paste one by mistake.

## Why

Stellar explorers are great for looking at one transaction, but painful when
you need to answer questions like:

- "Show me every USDC payment this account received in January."
- "Give my accountant a spreadsheet of this wallet's activity."
- "Did this payment link actually get paid, and when?"
- "Export this testnet account's operations so I can diff them in CI."

Horizon has the data, but raw operation JSON is verbose, pagination is easy to
get wrong, and direction/asset fields differ per operation type.
`lumen-ledger-export` normalizes all of that into flat, filterable records.

## Features

- CLI, TypeScript library, and a self-served **web dashboard**, Node.js >= 20,
  **zero runtime dependencies** (built-in `fetch` + `node:http` only).
- Dashboard: address/network/filter/search controls, summary cards,
  in/out-by-asset chart, current balances, CSV/JSON download, saved
  presets and export history. Accessible labels, keyboard focus, live
  status announcements, responsive layout.
- **Saved presets + export history** in a local JSON store
  (`.lumen-ledger/`), manageable from the CLI and the dashboard. No
  accounts, no auth, local-first.
- **Watch mode**: poll an account and emit each new operation once
  (dedupe by operation id, exponential backoff, Ctrl-C clean shutdown).
- **Multi-account exports** merged into one file with an `account`
  column, per-account summaries, and per-account error reporting.
- **Balance + period summary**: current balances plus decimal-safe
  (BigInt, no float rounding) in/out/net totals per asset.
- Mainnet, testnet, or any custom Horizon URL.
- Correct pagination by following Horizon's `_links.next` cursors, with a
  bounded `--max` record limit so exports never run away.
- Filters: date range, asset code (including native `XLM`), operation type,
  and direction (`in` / `out` / `self`) relative to the account.
- CSV (RFC 4180 escaping, spreadsheet-ready) and JSON output, to stdout or file.
- Stellar address validation with checksum verification before any request —
  typos fail fast with a clear message.
- Rate-limit and server-error handling: exponential backoff, honoring
  `Retry-After` on HTTP 429.
- Clear errors for unknown/unfunded accounts and wrong-network addresses.

## Quickstart

```bash
npm install
npm run build

# Web dashboard (then open http://127.0.0.1:4173)
node dist/src/cli.js serve
# or: npm run web

# Latest 1000 operations as CSV
node dist/src/cli.js GBRPYHIL2CI3FNQ4BXLFMNDLFJUNPU2HY3ZMFSHONUCEOASW7QC7OX2H

# Incoming USDC on testnet, saved to a file
node dist/src/cli.js G... --network testnet --asset USDC --direction in --output usdc-in.csv

# January activity as JSON
node dist/src/cli.js G... --from 2026-01-01 --to 2026-01-31 --format json

# Multiple accounts merged into one export (adds an `account` column)
node dist/src/cli.js G... G... --output combined.csv

# Balances + in/out summary for a period
node dist/src/cli.js balance G... --from 2026-01-01 --to 2026-01-31

# Watch an account for new activity (JSON lines, Ctrl-C to stop)
node dist/src/cli.js watch G... --interval 10

# Save a preset + record history, then manage them
node dist/src/cli.js G... --asset USDC --save-preset usdc-in --record
node dist/src/cli.js presets list
node dist/src/cli.js history list
```

Run `node dist/src/cli.js --help` for all options.

## Library usage

```ts
import { fetchActivity, fetchMultiAccountActivity, summarizeActivity, toCsv } from "lumen-ledger-export";

const records = await fetchActivity({
  account: "G...",
  network: "mainnet", // or "testnet", or horizonUrl: "https://..."
  maxRecords: 500,
  filter: { asset: "USDC", direction: "in", from: "2026-01-01" },
});

console.log(toCsv(records));
```

Each record is normalized to:
`createdAt, type, direction, amount, asset, assetIssuer, counterparty,
sourceAccount, transactionHash, id, pagingToken, successful`.

The dashboard looks like this: a query form (addresses, network, date
range, asset, direction, type, search), summary cards (record/transaction
counts, per-asset net and in/out), a CSS bar chart of in vs out per asset,
current balances, a results table, and saved presets/history panels.
See [docs/architecture.md](docs/architecture.md) for the module map and
API routes.

## How it works

1. The account address is validated locally (StrKey version byte + CRC16
   checksum). Secret keys are rejected outright.
2. Operations are fetched from
   `GET /accounts/{account}/operations` on the chosen Horizon server,
   following `_links.next` until `--max` matching records are collected or
   history is exhausted. A visited-URL guard prevents infinite loops.
3. Each operation is normalized: direction and counterparty are derived
   relative to your account, native asset becomes `XLM`, and
   `create_account` funding is treated as an incoming XLM transfer.
4. Filters are applied during pagination, then records are rendered as
   CSV or JSON.

## Limitations

- **Horizon history retention:** public Horizon servers may prune old
  history. Very old activity may require an archive Horizon or a data
  provider. If an export looks incomplete for an old account, this is the
  first thing to check.
- Amounts are exported exactly as Horizon reports them (decimal strings);
  no fiat conversion is performed.
- Only successful operations are included (`include_failed=false`).
- Soroban contract invocations appear as `invoke_host_function` operations;
  decoding contract events/arguments is on the roadmap.
- Horizon operations do not carry the transaction fee, so summaries report
  fees as unavailable (`null`) rather than guessing.
- The dashboard server has no auth by design (local-first). It binds to
  `127.0.0.1` by default; only expose it beyond localhost if you accept
  that anyone who can reach it can read local presets/history.
- This is not accounting or tax advice. Verify exports before filing anything.

## Security

- Never enter a secret key anywhere. This tool only needs a public address.
- The tool makes read-only `GET` requests to the Horizon URL you choose.
  If you pass a custom `--horizon-url`, you are trusting that server's data.
- See [SECURITY.md](SECURITY.md) for reporting vulnerabilities.

## Development

```bash
npm install
npm test        # builds, then runs unit tests with mocked Horizon responses
npm run typecheck
```

Tests need no network: Horizon responses are mocked, including pagination,
filtering, CSV escaping, address validation, and 429 backoff.

## Roadmap

See [docs/roadmap.md](docs/roadmap.md) and
[docs/issue-backlog.md](docs/issue-backlog.md) for planned work, including
streaming exports for very large accounts, Soroban event decoding, memo
extraction, watch webhooks, and an experimental Stellar RPC data source.

## Contributing

Contributions are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md).
Please read the [Code of Conduct](CODE_OF_CONDUCT.md).

## License

[MIT](LICENSE)
