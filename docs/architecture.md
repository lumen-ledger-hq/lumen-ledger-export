# Architecture

`lumen-ledger-export` is a local-first Stellar account activity platform:
a TypeScript library, a CLI, and a self-served web dashboard sharing one
core. Zero runtime dependencies; Node.js >= 20 built-ins only
(`fetch`, `node:http`, `node:fs`, `node:crypto`).

```
                 ┌────────────────────────────┐
   Browser ─────▶│ server.ts (node:http)      │──┐
                 │  dashboard.ts (inline UI)  │  │
                 └────────────────────────────┘  │
   CLI ─────────▶ cli.ts (subcommands)           ├──▶ horizon.ts ──▶ Horizon API
                 ┌────────────────────────────┐  │     (read-only GET)
   Library ─────▶│ index.ts (public API)      │──┘
                 └────────────────────────────┘
        activity.ts  normalize + filter Horizon operations
        summary.ts   decimal-safe in/out aggregation (BigInt, 7dp)
        export.ts    CSV (RFC 4180) / JSON rendering
        store.ts     local JSON presets + export history (.lumen-ledger/)
        watch.ts     polling watcher with dedupe + backoff
        validate.ts  StrKey checksum validation; secret keys rejected
        types.ts     shared types
```

## Design rules

1. **Read-only, public addresses only.** Every entry point (CLI, dashboard
   client JS, dashboard API, store) validates `G...` addresses with the
   StrKey checksum and explicitly rejects `S...` secret keys. The tool
   never signs anything and never needs a secret.
2. **Local-first.** Presets and export history live in one JSON file
   (`.lumen-ledger/store.json` by default, `--store-dir` to change).
   Writes are atomic (temp file + rename). No accounts, no auth, no
   telemetry, no external assets in the dashboard page.
3. **Zero runtime dependencies.** TypeScript + `@types/node` are dev-only.
   The dashboard is one inline HTML page; charts are CSS bars.
4. **Decimal-safe money math.** Amounts are aggregated as BigInt scaled by
   1e7 (Stellar's 7 decimal places), never floats.
5. **Bounded work.** Exports have `--max` caps, pagination follows
   `_links.next` with a loop guard, watch mode dedupes by operation id and
   backs off exponentially on errors, and the API caps accounts per
   request and request-body size.
6. **Testable without network.** Horizon access goes through injectable
   `fetchFn`/`sleepFn`; unit tests mock Horizon responses, including the
   server API tests.

## Data flow (export)

1. Validate account address(es) locally.
2. `GET /accounts/{account}/operations` on the chosen Horizon server,
   following `_links.next` until the record cap or end of history;
   429/5xx retry with backoff honoring `Retry-After`.
3. Normalize each operation (direction/counterparty relative to the
   account, native asset → `XLM`, `create_account` funding → incoming).
4. Apply filters during pagination; for multi-account exports, tag each
   record with its account, dedupe per account+id, merge and sort.
5. Render CSV/JSON, a summary, or dashboard JSON; optionally save a preset
   and/or record the export in local history.

## Server API

Served by `lumen-ledger-export serve` (default `127.0.0.1:4173`):

| Route | Purpose |
|---|---|
| `GET /` | Dashboard page |
| `GET /api/health` | Liveness check |
| `GET /api/activity?accounts=G...,G...&network=&from=&to=&asset=&type=&direction=&max=` | Records + summary + per-account summary + errors |
| `GET /api/summary?...` | Summary only |
| `GET /api/balances?accounts=...` | Current balances per account |
| `GET /api/export?...&format=csv\|json` | File download |
| `GET/POST /api/presets`, `GET/DELETE /api/presets/:id` | Preset CRUD |
| `GET/POST /api/history`, `GET/DELETE /api/history/:id` | History CRUD |

The server is meant for local use. If you bind it beyond localhost
(`--host 0.0.0.0`), anyone who can reach it can read your presets/history
and trigger Horizon requests — there is intentionally no auth in the
local-first design.
