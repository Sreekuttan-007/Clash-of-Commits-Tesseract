# Security policy

## Reporting a vulnerability

Please do not open a public issue. Use GitHub's private vulnerability reporting on this repository ("Security" → "Report a vulnerability"), and include a description, steps to reproduce, and the impact you expect. We aim to acknowledge reports within three days.

## Scope

Kascade is a hackathon prototype and has not been audited. Do not use it with real funds.

The threat model, and the test that covers each threat, is in the README's [Security model](README.md#security-model). In short:

- **Contracts:**
  - EIP-712 signed events, with replay protection on a semantic event id plus a deadline.
  - Pull payments from a single vault.
  - `nonReentrant` on every entry point that moves value.
  - Gas- and return-capped hooks.
  - Invariant tests for solvency.
- **Relayer:**
  - HMAC over the raw bytes, compared in constant time, with secret rotation.
  - Separate keys for signing and for gas.
  - Zod validation at every boundary.
  - Security headers on every response.
  - A rate-limited, origin-checked AI endpoint with a prompt-injection filter.
  - Demo endpoints that exist only with `DEMO_MODE=true` and refuse other browser origins.
- **Web:**
  - No secrets in the browser.
  - A hash-based Content-Security-Policy in production.
  - Only `http(s)` links are rendered.

## Secrets

- Keys and the webhook secret come from the environment (`.env`, never committed).
- For local development, `scripts/dev-env.mjs` fills blank keys from Anvil's public test mnemonic, in memory only.
- The Groq key stays on the relayer.
