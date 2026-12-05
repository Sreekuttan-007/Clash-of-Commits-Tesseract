# 0002. The relayer uses separate keys to sign events and to pay gas

**Status:** Accepted

## Context

The relayer must both sign events and send transactions. A hot key that holds gas money is the key most likely to leak.

## Decision

There are two keys:

- **The oracle key** signs EIP-712 events. It holds the adapter's `ORACLE_SIGNER_ROLE` and no ETH.
- **The submitter key** pays gas. It holds no role, so it cannot forge an event.

The relayer refuses to start if both are the same key. The admin can rotate oracle signers, and several can be active during a rotation.

## Consequences

- A leaked gas key lets an attacker waste that key's ETH, not move escrow.
- The domain separator binds the chain id and the adapter address, so a signature cannot be replayed on another chain or deployment.
- The cost is one extra secret to manage. `config.ts` validates both keys at startup.
