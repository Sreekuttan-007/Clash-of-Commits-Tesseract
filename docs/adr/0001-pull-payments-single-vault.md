# 0001. All ETH lives in one vault; recipients pull their payments

**Status:** Accepted

## Context

A cascade can pay several parties in one transaction. If the engine pushed ETH to each recipient, any one of them could make the whole cascade revert, or re-enter it while it runs: a contract that rejects ETH or burns gas would be enough.

## Decision

`EscrowVault` is the only contract that holds ETH. It tracks escrow per commitment and a pending balance per account. When a commitment executes, the engine *credits* the recipient, and each recipient calls `withdraw` later. The engine and the condition plugins hold no funds and no allowances.

## Consequences

- One recipient can no longer block another's payment or the rest of the cascade.
- Re-entrancy has nowhere useful to go. Every entry point that moves value is also `nonReentrant`.
- Solvency is one invariant: vault balance ≥ total escrowed + total pending. `EscrowInvariantTest` checks it under thousands of random calls.
- The cost is one extra transaction for recipients. The UI shows a withdrawable balance with a single button.
