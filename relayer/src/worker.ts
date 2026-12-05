import { SubmitError, type EventSubmitter } from "./chain.js";
import { classifyDelivery, commitShaToBytes32, type ObservedEvent, type UpstreamEvent } from "./events.js";
import type { TagResolver } from "./githubApi.js";
import type { Logger } from "./logger.js";
import type { EventSigner } from "./signer.js";
import type { Delivery, DeliveryStore } from "./store.js";

/** What the worker needs: the queue, the signer, the submitter and its retry policy. */
export interface WorkerOptions {
  store: DeliveryStore;
  resolver: TagResolver;
  signer: EventSigner;
  submitter: EventSubmitter;
  log: Logger;
  /** Seconds a signed event stays valid. Each retry signs a fresh one. */
  eventTtlSeconds?: number;
  maxAttempts?: number;
  /** Milliseconds to wait before attempt number `attempt` (1-based) is retried. */
  retryDelayMs?: (attempt: number) => number;
  pollIntervalMs?: number;
  now?: () => number;
}

const defaultRetryDelay = (attempt: number): number => Math.min(2 ** attempt * 1_000, 5 * 60_000);

/**
 * Background worker: takes verified deliveries off the queue, turns them into signed events
 * and submits them. Off-chain code only observes and submits; it decides nothing about money.
 * The contract re-checks the signature, the deadline, replay and every condition.
 */
export class Worker {
  private readonly store: DeliveryStore;
  private readonly resolver: TagResolver;
  private readonly signer: EventSigner;
  private readonly submitter: EventSubmitter;
  private readonly log: Logger;
  private readonly ttl: number;
  private readonly maxAttempts: number;
  private readonly retryDelayMs: (attempt: number) => number;
  private readonly pollIntervalMs: number;
  private readonly now: () => number;

  private timer: NodeJS.Timeout | undefined;
  private running = false;

  constructor(options: WorkerOptions) {
    this.store = options.store;
    this.resolver = options.resolver;
    this.signer = options.signer;
    this.submitter = options.submitter;
    this.log = options.log;
    this.ttl = options.eventTtlSeconds ?? 600;
    this.maxAttempts = options.maxAttempts ?? 5;
    this.retryDelayMs = options.retryDelayMs ?? defaultRetryDelay;
    this.pollIntervalMs = options.pollIntervalMs ?? 2_000;
    this.now = options.now ?? Date.now;
  }

  /** Starts polling. Deliveries interrupted by a crash are put back in the queue first. */
  start(): void {
    const recovered = this.store.recoverInterrupted(this.now());
    if (recovered > 0) this.log.warn("requeued interrupted deliveries", { count: recovered });
    this.timer = setInterval(() => void this.drain(), this.pollIntervalMs);
    this.timer.unref();
    void this.drain();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }

  /** Asks the worker to look at the queue now, e.g. right after a delivery was accepted. */
  wake(): void {
    void this.drain();
  }

  /** Processes every delivery that is due. Safe to call concurrently: a second call is a no-op. */
  async drain(): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    let processed = 0;
    try {
      for (let next = this.store.claimNext(this.now()); next; next = this.store.claimNext(this.now())) {
        await this.process(next);
        ++processed;
      }
    } finally {
      this.running = false;
    }
    return processed;
  }

  private async process(delivery: Delivery): Promise<void> {
    const fields = { deliveryId: delivery.deliveryId, event: delivery.eventName, attempt: delivery.attempts };

    let payload: unknown;
    try {
      payload = JSON.parse(delivery.payload);
    } catch {
      this.store.markIgnored(delivery.id, "payload is not valid JSON", this.now());
      this.log.warn("ignored delivery", { ...fields, reason: "invalid JSON" });
      return;
    }

    const classification = classifyDelivery(delivery.eventName, payload);
    if (classification.type === "ignored") {
      this.store.markIgnored(delivery.id, classification.reason, this.now());
      this.log.info("ignored delivery", { ...fields, reason: classification.reason });
      return;
    }

    try {
      const txHash = await this.relay(classification.event);
      this.store.markDone(delivery.id, txHash, null, this.now());
      this.log.info("relayed event", { ...fields, eventId: classification.event.eventId, txHash });
    } catch (error) {
      this.handleFailure(delivery, error, fields);
    }
  }

  /** Resolves the commit, signs a fresh event and submits it. Returns the transaction hash. */
  private async relay(observed: ObservedEvent): Promise<`0x${string}`> {
    const sha = observed.tag ? await this.resolver.resolveTagCommit(observed.repoFullName, observed.tag) : undefined;
    const now = Math.floor(this.now() / 1000);
    // Attest when the event happened, but never a time in the future.
    const issuedAt = BigInt(Math.min(observed.occurredAt ?? now, now));
    const event: UpstreamEvent = {
      eventId: observed.eventId,
      kind: observed.kind,
      repoId: observed.repoId,
      commitSha: commitShaToBytes32(sha),
      severity: observed.severity,
      issuedAt,
      deadline: BigInt(now + this.ttl), // valid from signing time, so a late retry still lands
    };
    return this.submitter.submit(event, await this.signer.sign(event));
  }

  private handleFailure(delivery: Delivery, error: unknown, fields: Record<string, unknown>): void {
    const message = error instanceof Error ? error.message : String(error);
    const failure = error instanceof SubmitError ? error.failure : "transient";

    if (failure === "duplicate") {
      // The semantic event id was already consumed on-chain: the work is done, nothing to retry.
      this.store.markDone(delivery.id, null, message, this.now());
      this.log.info("event already on-chain", { ...fields, reason: message });
    } else if (failure === "permanent" || delivery.attempts >= this.maxAttempts) {
      this.store.markFailed(delivery.id, message, this.now());
      this.log.error("giving up on delivery", { ...fields, reason: message });
    } else {
      const retryAt = this.now() + this.retryDelayMs(delivery.attempts);
      this.store.markRetry(delivery.id, message, retryAt, this.now());
      this.log.warn("will retry delivery", { ...fields, reason: message, retryAt });
    }
  }
}
