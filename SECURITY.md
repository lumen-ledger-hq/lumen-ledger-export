# Security Policy

## Design principles

- **Read-only.** lumen-ledger-export only makes `GET` requests to a Horizon
  server. It never signs or submits transactions.
- **Public addresses only.** The tool validates that input is a public
  Stellar address (`G...`) and explicitly rejects secret keys (`S...`).
  Never enter a secret key into this tool, an issue, or a pull request.
- **No telemetry.** The tool sends nothing anywhere except the Horizon URL
  you configure (mainnet/testnet by default).

## Supported versions

Only the latest release on the `main` branch is supported with security fixes.

## Reporting a vulnerability

Please do not open a public issue for security problems. Instead, contact the
maintainer privately (for example via GitHub's private vulnerability reporting
on this repository, once enabled) with:

- a description of the issue and its impact,
- steps to reproduce (redact any real account addresses if you prefer),
- the version/commit you tested.

You should receive an acknowledgement within a few days. Please give the
maintainer reasonable time to fix the issue before disclosing it publicly.
