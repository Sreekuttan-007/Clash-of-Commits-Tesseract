import { DatabaseSync } from "node:sqlite";

/** Where a delivery is in the queue. */
export type DeliveryStatus = "pending" | "processing" | "done" | "ignored" | "failed";

export interface Delivery {
  id: number;
  /** GitHub's `X-GitHub-Delivery` GUID. Unique: the first level of de-duplication. */
  deliveryId: string;
  eventName: string;
  payload: string;
  status: DeliveryStatus;
  attempts: number;
  nextAttemptAt: number;
  detail: string | null;
  txHash: string | null;
  receivedAt: number;
  updatedAt: number;
}

interface Row {
  id: number;
  delivery_id: string;
  event_name: string;
  payload: string;
  status: DeliveryStatus;
  attempts: number;
  next_attempt_at: number;
  detail: string | null;
  tx_hash: string | null;
  received_at: number;
  updated_at: number;
}

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS deliveries (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    delivery_id     TEXT    NOT NULL UNIQUE,
    event_name      TEXT    NOT NULL,
    payload         TEXT    NOT NULL,
    status          TEXT    NOT NULL CHECK (status IN ('pending','processing','done','ignored','failed')),
    attempts        INTEGER NOT NULL DEFAULT 0,
    next_attempt_at INTEGER NOT NULL,
    detail          TEXT,
    tx_hash         TEXT,
    received_at     INTEGER NOT NULL,
    updated_at      INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS deliveries_queue ON deliveries (status, next_attempt_at);
`;

const toDelivery = (row: Row): Delivery => ({
  id: row.id,
  deliveryId: row.delivery_id,
  eventName: row.event_name,
  payload: row.payload,
  status: row.status,
  attempts: row.attempts,
  nextAttemptAt: row.next_attempt_at,
  detail: row.detail,
  txHash: row.tx_hash,
  receivedAt: row.received_at,
  updatedAt: row.updated_at,
});

/**
 * Durable queue of webhook deliveries, backed by SQLite.
 *
 * GitHub waits about 10 seconds for a response and does not retry, so the server verifies a
 * delivery, writes it here, answers 202, and a worker processes it afterwards. The UNIQUE
 * constraint on `delivery_id` is what makes redeliveries harmless.
 * All times are unix milliseconds supplied by the caller, which keeps the store deterministic.
 */
export class DeliveryStore {
  private readonly db: DatabaseSync;

  constructor(path = ":memory:") {
    this.db = new DatabaseSync(path);
    this.db.exec("PRAGMA journal_mode = WAL;");
    this.db.exec(SCHEMA);
  }

  /** Queues a delivery. Returns false, changing nothing, if this delivery id was seen before. */
  enqueue(deliveryId: string, eventName: string, payload: string, now: number): boolean {
    const result = this.db
      .prepare(
        `INSERT OR IGNORE INTO deliveries
           (delivery_id, event_name, payload, status, next_attempt_at, received_at, updated_at)
         VALUES (?, ?, ?, 'pending', ?, ?, ?)`,
      )
      .run(deliveryId, eventName, payload, now, now, now);
    return result.changes > 0;
  }

  /** Atomically takes the oldest pending delivery that is due, marking it `processing`. */
  claimNext(now: number): Delivery | undefined {
    const row = this.db
      .prepare(
        `UPDATE deliveries
            SET status = 'processing', attempts = attempts + 1, updated_at = ?
          WHERE id = (SELECT id FROM deliveries
                       WHERE status = 'pending' AND next_attempt_at <= ?
                       ORDER BY id LIMIT 1)
        RETURNING *`,
      )
      .get(now, now) as Row | undefined;
    return row && toDelivery(row);
  }

  markDone(id: number, txHash: string | null, detail: string | null, now: number): void {
    this.finish(id, now, { status: "done", detail, txHash });
  }

  markIgnored(id: number, reason: string, now: number): void {
    this.finish(id, now, { status: "ignored", detail: reason, txHash: null });
  }

  markFailed(id: number, error: string, now: number): void {
    this.finish(id, now, { status: "failed", detail: error, txHash: null });
  }

  /** Puts a delivery back in the queue to be tried again at `nextAttemptAt`. */
  markRetry(id: number, error: string, nextAttemptAt: number, now: number): void {
    this.db
      .prepare(`UPDATE deliveries SET status = 'pending', detail = ?, next_attempt_at = ?, updated_at = ? WHERE id = ?`)
      .run(error, nextAttemptAt, now, id);
  }

  /** After a crash, deliveries left `processing` go back to `pending`. Returns how many. */
  /** Forgets every delivery. Used by the demo reset, so the queue starts empty again. */
  clear(): void {
    this.db.exec("DELETE FROM deliveries");
  }

  recoverInterrupted(now: number): number {
    const result = this.db
      .prepare(`UPDATE deliveries SET status = 'pending', updated_at = ? WHERE status = 'processing'`)
      .run(now);
    return Number(result.changes);
  }

  get(deliveryId: string): Delivery | undefined {
    const row = this.db.prepare(`SELECT * FROM deliveries WHERE delivery_id = ?`).get(deliveryId) as Row | undefined;
    return row && toDelivery(row);
  }

  recent(limit: number): Delivery[] {
    const rows = this.db.prepare(`SELECT * FROM deliveries ORDER BY id DESC LIMIT ?`).all(limit) as unknown as Row[];
    return rows.map(toDelivery);
  }

  countByStatus(): Record<DeliveryStatus, number> {
    const counts: Record<DeliveryStatus, number> = { pending: 0, processing: 0, done: 0, ignored: 0, failed: 0 };
    const rows = this.db.prepare(`SELECT status, COUNT(*) AS n FROM deliveries GROUP BY status`).all() as unknown as {
      status: DeliveryStatus;
      n: number;
    }[];
    for (const { status, n } of rows) counts[status] = n;
    return counts;
  }

  close(): void {
    this.db.close();
  }

  private finish(
    id: number,
    now: number,
    outcome: { status: DeliveryStatus; detail: string | null; txHash: string | null },
  ): void {
    this.db
      .prepare(`UPDATE deliveries SET status = ?, detail = ?, tx_hash = ?, updated_at = ? WHERE id = ?`)
      .run(outcome.status, outcome.detail, outcome.txHash, now, id);
  }
}
