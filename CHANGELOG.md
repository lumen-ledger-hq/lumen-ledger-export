# Changelog

All notable changes to this project will be documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.2.0] - 2026-12-23

### Added

- Web dashboard served by the tool itself (`serve` command / `npm run web`):
  address + network + date/asset/type/direction/search filters, summary
  cards, in/out-by-asset chart, current balances, CSV/JSON download,
  accessible and responsive, secret keys rejected in browser and API.
- Local-first saved export presets and export history (JSON store under
  `.lumen-ledger/`), with CLI (`presets`/`history` list/show/delete,
  `--save-preset`, `--record`) and dashboard API CRUD.
- Watch mode (`watch` command): polls Horizon, emits each new operation
  once as JSON lines, dedupes by operation id, exponential backoff,
  graceful Ctrl-C.
- Multi-account merged exports with an `account` column, per-account
  summaries, and partial-failure reporting (exit code 3).
- Balance command/API: current balances plus decimal-safe (BigInt)
  in/out/net period summaries (`--summary` on export too).
- Architecture and roadmap docs; refreshed issue backlog.

### Changed

- CLI now takes subcommands (`serve`, `watch`, `balance`, `presets`,
  `history`); plain export usage is unchanged and now accepts multiple
  account addresses.

## [0.1.0] - 2026-12-23

### Added

- TypeScript library (`fetchActivity`, `filterActivity`, `toCsv`, `toJson`,
  `isValidAccountAddress`) with zero runtime dependencies, Node.js >= 20.
- CLI with mainnet/testnet/custom Horizon URL, date/asset/type/direction
  filters, `--max` bound, ascending/descending order, CSV/JSON output to
  stdout or file.
- Correct Horizon pagination via `_links.next`, with a loop guard.
- HTTP 429/5xx retry with exponential backoff honoring `Retry-After`.
- Stellar StrKey address validation (version byte + CRC16 checksum);
  secret keys are explicitly rejected.
- Unit tests with mocked Horizon responses (pagination, filtering, CSV
  escaping, validation, backoff, CLI parsing).
- README, contributing guide, code of conduct, security policy, CI workflow,
  issue/PR templates, maintainer guide, and a scoped issue backlog.
