# Contributing to Kascade

## Set up

```bash
git clone --recursive <repo> && cd kascade
npm install      # installs contracts/, relayer/ and web/, and the forge-std submodule
npm run dev      # Anvil, deploy, seed, relayer and web app at http://localhost:5173
```

Foundry (`forge`, `anvil`) must be on your `PATH`. Node 22.13 or newer.

## Before you push

```bash
npm run check
```

This runs what CI runs, except the browser tests: format, lint, type checks, the unit tests of all three packages, and the web build with its bundle budget. CI also runs Playwright (the demo, the guided demo, the circuit breaker, and axe in both themes on desktop and phone) and the 8-step scenario against a live chain.

## The rules the code follows

They are enforced, so a pull request that breaks one fails CI:

| Rule | Limit |
| --- | --- |
| Complexity per function | 8 |
| Function length | 40 lines (60 for React components) |
| Parameters | 4 (pass an object for more) |
| Nesting | 3 blocks, 3 callbacks |
| Module size | 300 lines |
| Exported functions, components, hooks, classes and types | Have a doc comment |
| Layers | Imports only point down (see [ARCHITECTURE.md](ARCHITECTURE.md)) |
| Lint | Type-aware presets, zero warnings |
| Non-null assertions (`!`) | None outside tests: handle a missed lookup instead |
| Node scripts (`scripts/`) | Same limits, plus `// @ts-check` with JSDoc types |

Other conventions:

- **Validate at the boundary.** Anything from outside the process is parsed with a Zod schema before use: webhooks, request bodies, `deployment.json`, relayer responses.
- **Keep logic pure.** Put rules in `web/src/lib` or the relayer's pure modules, where they are easy to unit- and property-test. Hooks and components wire them up.
- **Name your numbers.** A literal that means something (a timeout, a limit, a colour) gets a named constant with a one-line comment.
- **Explain any lint suppression.** Write the reason on the same line (`// eslint-disable-next-line rule -- why`).
- **Tests.** Every change comes with tests. Contracts use Foundry (unit, fuzz, invariant), the relayer uses `node:test`, and the web app uses Vitest with Testing Library and axe-core.

## Commits

Use small commits, each with a message that says what changed and why, in the imperative ("Relayer: refuse cross-site calls to the demo endpoints"). Never commit `.env` or any key.
