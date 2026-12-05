# 0003. Conditions are re-checked on-chain by allow-listed plugins

**Status:** Accepted

## Context

An off-chain check is stale by the time its transaction lands. Between the relayer seeing a release and the event arriving on-chain, a commitment may have been cancelled or expired, or a maintainer removed.

## Decision

Every condition is an `ICondition` plugin that the engine calls at execution time: `ReleaseSeverityCondition` and `MaintainerApprovalCondition`. The admin allow-lists the plugins. Each call is wrapped in `try/catch`, and a plugin that reverts or has been removed from the list counts as "not met".

## Consequences

- The relayer only *observes and submits*. It cannot make a commitment fire that the chain would not.
- An old release cannot fire a commitment created after it: the condition requires `issuedAt >= createdAt` and the same repository.
- A buggy plugin makes its commitments unexecutable but still refundable. It never blocks other events.
- New kinds of condition can be added without touching the engine.
