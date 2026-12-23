# Contributing to lumen-ledger-export

Thanks for your interest! This is a small, focused tool: export Stellar
account activity from Horizon to CSV/JSON, read-only, with zero runtime
dependencies. Contributions that keep it small, correct, and safe are welcome.

## Getting started

```bash
git clone <repo-url>
cd lumen-ledger-export
npm install
npm test
npm run typecheck
```

Node.js >= 20 is required. Tests mock Horizon responses, so they run offline.

## Ground rules

- **Read-only, always.** Never add features that request, accept, store, or
  transmit secret keys (`S...`) or sign transactions. Public addresses only.
- **No new runtime dependencies** without discussing it in an issue first.
  Dev dependencies for testing/tooling are fine.
- **Tests for behavior changes.** Pagination, filtering, normalization, CSV
  escaping, and error handling all have unit tests — extend them.
- Keep the CLI output stable: CSV columns and JSON field names are a public
  interface. Note breaking changes in `CHANGELOG.md`.

## Workflow

1. Open or pick an issue and wait for maintainer assignment if you are
   contributing through a bounty program (e.g. Drips Wave).
2. Create a branch from `main` (never commit directly to `main`).
3. Make your change with tests. Run `npm test` and `npm run typecheck`.
4. Open a pull request describing the change, linking the issue
   (`Closes #<number>`), and including test evidence.

## Issue quality

Good issues include: the problem, expected behavior, acceptance criteria, and
how to verify the fix. For bugs, include the command you ran (with the account
address redacted if you prefer), the network, and the full error output.

## Code style

- TypeScript, strict mode, ES modules.
- Prefer small pure functions (see `src/activity.ts`, `src/export.ts`) and
  injectable dependencies for network/time (see `src/horizon.ts`) so logic
  stays testable without live network calls.
