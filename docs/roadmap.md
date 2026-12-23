# Roadmap

## Shipped

- **v0.1.0 — Exporter MVP:** CLI + library, Horizon pagination, filters,
  CSV/JSON export, address validation, 429 backoff, mocked tests.
- **v0.2.0 — Platform:** local web dashboard (filters, search, summary
  cards, in/out chart, balances, downloads), saved presets + export
  history (local JSON store), watch mode, multi-account merged exports,
  balance + period summary command/API, decimal-safe aggregation.

## Next

- Streaming exports for very large accounts (async generator + CLI
  `--stream`), so output starts immediately and memory stays bounded.
- Transaction memo extraction (`--include-memos`) for accounting references.
- Soroban `invoke_host_function` decoding (contract id, function name).
- Resume/incremental exports with a cursor file.
- Accounting formats (OFX/QIF) and pretty amount formatting.
- Dashboard polish: saved-preset scheduling, dark/light toggle, export
  from history entries, per-account summary cards.

## Later / exploratory

- Optional hosted read-only demo deployment (still no secret keys, ever).
- Webhook notifications from watch mode.
- Stellar RPC data source alongside Horizon (Horizon history is pruned on
  public servers; RPC/archive providers can fill gaps).
- Plugin formatters for bookkeeping tools.

See [issue-backlog.md](issue-backlog.md) for scoped, contributor-ready
issues with acceptance criteria.
