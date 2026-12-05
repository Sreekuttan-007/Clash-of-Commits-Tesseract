# Changelog

All notable changes. Dates are when the change landed on `main`.

## 2026-12-05

### Added

- Guided demo: two tracks (release cascade, security advisory). Each step has a talk track and a Run button that performs it for real, and progress is read from chain state.
- One-click demo reset: the relayer reverts Anvil to its seeded snapshot and clears the queue (`POST /dev/reset`, demo mode only).
- The presenter script ([docs/DEMO_SCRIPT.md](docs/DEMO_SCRIPT.md)) and a Playwright test that runs both tracks.
- [ARCHITECTURE.md](ARCHITECTURE.md), architecture decision records, CONTRIBUTING and SECURITY.
- Architecture tests for the relayer and the web app: imports point down, pure modules do no I/O, every module stays at 300 lines or fewer, and every export is documented.
- Sign-in page with a 3D chain that links as you type, the AI node explainer, the cascade animation, and the torch banner.
- Property-based tests, coverage reports, a bundle budget and a production Content-Security-Policy.

### Changed

- Stricter code limits everywhere: complexity 8, 40-line functions (60 for components), 4 parameters, nesting 3.
- The relayer's HTTP server is split into a router and one module per route (`routes/webhook`, `routes/explain`, `routes/demo`).
- `web/src/lib` holds only pure logic and types: shared types moved down from hooks and components.
- Large components and hooks are split into focused pieces: the workspace, graph, cascade overlay, bounty board, sign-in page and guided demo.

### Security

- `/dev/reset` and `/dev/simulate` refuse requests from other browser origins, as `/explain` already did.
- Zod validation at every boundary, a prompt-injection filter, and security headers on every relayer response.

## 2026-12-04

### Added

- Contracts:
  - Project registry and commitment engine with plugin conditions.
  - Escrow vault with pull payments.
  - EIP-712 event adapter.
  - Blast Radius preview.
  - CVE circuit breaker.
  - Gas-capped grant hooks.
- Relayer: HMAC-verified webhook receiver, SQLite queue, worker with retries, oracle signer, and a reconcile command.
- Web app: dependency graph, commitment builder, bounty board, activity feed, and a demo control panel.
- CI: contracts (fmt, build, test, Slither), relayer, web, Playwright, and the 8-step scenario.
