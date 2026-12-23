# Issue Backlog

Well-scoped future issues for lumen-ledger-export. Create these as real
GitHub issues after publishing (add labels and any extra context first).
Suggested Drips complexity: Trivial 100 / Medium 150 / High 200 points.
Every issue must keep the ground rules: read-only, public addresses only,
zero runtime dependencies unless discussed, tests with mocked Horizon data.

Completed in v0.2.0 and removed from this backlog: balance-change summary,
multiple accounts in one export, watch mode, web UI.

---

## 1. Streaming export for very large accounts — High (200)

**Problem:** `fetchActivity` collects all records in memory; accounts with
100k+ operations can exhaust memory or take very long before output starts.

**Acceptance criteria:**
- Add an async-generator API (e.g. `streamActivity`) yielding records page by page.
- CLI streams CSV/JSON-lines output when `--stream` is passed.
- Existing `fetchActivity` behavior unchanged; tests cover multi-page streaming and early termination.

## 2. Extract transaction memos into records — Medium (150)

**Problem:** Payment memos (invoice IDs, references) are essential for
accounting but are not in the operations response.

**Acceptance criteria:**
- Optionally join memo data (`--include-memos`) via transaction lookups, batched/cached per transaction hash.
- `memo` and `memoType` fields in JSON; new CSV columns appended without breaking existing column order.
- Tests mock both endpoints; failures to fetch a memo degrade gracefully with a warning, not a crash.

## 3. `--failed` flag to include failed operations — Trivial (100)

**Problem:** Failed operations are excluded (`include_failed=false`), which
hides debugging information developers sometimes need.

**Acceptance criteria:**
- `--failed` CLI flag and `includeFailed` library option.
- `successful` field correctly reflects failed operations in output.
- Tests assert the query parameter and normalization.

## 4. Soroban `invoke_host_function` decoding — High (200)

**Problem:** Contract invocations show as opaque operations; developers
cannot tell which contract/function was called from the export.

**Acceptance criteria:**
- Decode contract ID and function name from Horizon operation fields where available; expose as `contractId` / `functionName`.
- Graceful fallback to current behavior when fields are absent.
- Fixture-based tests with realistic Soroban operation payloads.

## 5. Resume / incremental export with cursor file — Medium (150)

**Problem:** Re-exporting full history every run is wasteful; accountants
want "only what's new since last export".

**Acceptance criteria:**
- `--since-cursor <file>` reads a paging token, exports newer records, and updates the file atomically.
- Handles missing/corrupt cursor files with clear errors.
- Tests cover first run, subsequent run, and no-new-records run.

## 6. Config file support — Trivial (100)

**Problem:** Repeated flag combinations (network, asset, output path) are tedious.

**Acceptance criteria:**
- Optional `lumen-ledger.config.json` with documented schema; CLI flags override file values.
- Invalid config produces a clear, actionable error.
- Tests cover precedence: flags > config > defaults.

## 7. Human-readable amounts and asset metadata — Trivial (100)

**Problem:** Amounts like `10.0000000` and bare asset codes are hard to scan;
issuer home domains help identify assets.

**Acceptance criteria:**
- `--pretty` trims trailing zeros in amounts for display formats only (JSON keeps raw values).
- Optional issuer domain lookup behind a flag, cached per issuer.
- Tests cover amount formatting edge cases (integers, tiny amounts).

## 8. Export to accounting-friendly formats (OFX/QIF) — Medium (150)

**Problem:** Accountants import OFX/QIF into bookkeeping tools; CSV needs manual mapping.

**Acceptance criteria:**
- `--format ofx` (or qif) produces a valid file importable by common tools, with documented field mapping.
- Amounts signed by direction; memos/counterparties mapped to payee/memo fields.
- Golden-file tests for a fixed record set.

## 9. Horizon error diagnostics and `--verbose` mode — Trivial (100)

**Problem:** When Horizon is slow or rate-limiting, users cannot see what the tool is doing.

**Acceptance criteria:**
- `--verbose` logs page URLs, record counts, retries, and delays to stderr (stdout stays clean for piping).
- Errors include the failing URL and HTTP status.
- Tests assert verbose output goes to stderr only.

## 10. Property-based tests for normalization and CSV — Medium (150)

**Problem:** Operation payloads vary widely; example-based tests may miss edge cases.

**Acceptance criteria:**
- Generated operation fixtures (random types, assets, directions, special characters) round-trip through normalization + CSV parsing without data loss.
- No new runtime dependencies; dev-only tooling is acceptable.
- Failing seeds are reproducible in CI output.

## 11. Dashboard: re-run export from history and preset scheduling — Medium (150)

**Problem:** History entries are read-only records; users must retype
settings to repeat an export, and presets cannot run on a schedule.

**Acceptance criteria:**
- "Re-run" action on history entries and presets that restores all settings and fetches fresh data.
- Optional local schedule (interval) for a preset while `serve` is running, with results appended to history; clearly documented as local-only.
- API + UI tests with mocked Horizon; no secret-key input anywhere.

## 12. Watch mode webhooks — Medium (150)

**Problem:** Developers want watch events pushed to their own systems, not
just printed.

**Acceptance criteria:**
- `watch --webhook <url>` POSTs each new record as JSON with a documented payload and optional HMAC signature header from an env var.
- Retry with backoff on webhook failure without blocking polling; failures logged to stderr.
- Tests use a local mock HTTP server; no external network in tests.

## 13. Dashboard accessibility and theme pass — Trivial (100)

**Problem:** The dashboard is functional but unpolished: no theme toggle,
table can be hard to scan, and keyboard/screen-reader flow is untested.

**Acceptance criteria:**
- Light/dark toggle persisted in localStorage; respects `prefers-color-scheme` by default.
- Sortable table columns, visible focus states, aria-sort attributes, skip-to-results link.
- Manual checklist documented in the PR; existing API behavior unchanged.

## 14. Stellar RPC data source (experimental) — High (200)

**Problem:** Public Horizon history is pruned; some users need another data
source for recent activity and contract events.

**Acceptance criteria:**
- Optional `--source rpc` mode fetching recent account activity/events from a configurable Stellar RPC endpoint, normalized to the same record shape where feasible.
- Clear documentation of differences vs Horizon (retention, fields, fees).
- Mocked RPC fixtures in tests; Horizon remains the default.
