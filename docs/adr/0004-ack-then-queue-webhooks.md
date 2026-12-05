# 0004. Webhooks are acknowledged at once and processed from a durable queue

**Status:** Accepted

## Context

GitHub waits about 10 seconds for an answer and does not retry a failed delivery on its own. Signing and submitting a transaction can take longer than that, and the chain may be briefly unavailable.

## Decision

The receiver does four things, quickly:

1. Verify the HMAC over the raw bytes.
2. Store the delivery id in SQLite (unique, so duplicates are ignored).
3. Answer 202.
4. Leave the rest to the background worker.

The worker retries transient failures with backoff. It drops permanent failures (an unknown repository, an invalid event) with a reason. A reconcile command asks GitHub to redeliver anything that failed while the relayer was down.

## Consequences

- No webhook is lost to a slow chain, and none is processed twice: the delivery id is unique, and the on-chain `eventId` is consumed only once.
- The demo shows the queue live, so the audience can see a delivery go from pending to done.
- The cost is a small amount of local state. The queue holds delivery ids and payloads only, and no keys.
