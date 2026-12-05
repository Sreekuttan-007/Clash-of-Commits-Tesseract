/**
 * POST /webhooks/github. For a GitHub delivery it does exactly four things, quickly: verify the
 * HMAC over the raw bytes, record the delivery id durably, answer 202, and leave the rest to the
 * background worker. GitHub gives up after about 10 seconds and never retries.
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import { verifySignature } from "../hmac.js";
import { BodyTooLarge, header, readRawBody, sendJson, type Handler } from "../http.js";
import type { Logger } from "../logger.js";
import type { DeliveryStore } from "../store.js";

/** What the webhook route needs. */
export interface WebhookRouteOptions {
  store: DeliveryStore;
  /** Current secret first, previous secret second (during rotation). */
  secrets: readonly string[];
  log: Logger;
  maxBodyBytes: number;
  now: () => number;
  /** Called after a delivery is queued, so the worker can pick it up immediately. */
  onAccepted: () => void;
}

/** Answers 413 and drops the connection, so the rest of an oversized upload is discarded. */
function refuseOversized(request: IncomingMessage, response: ServerResponse): void {
  response.setHeader("connection", "close");
  response.on("finish", () => request.destroy());
  sendJson(response, 413, { error: "payload too large" });
}

/** The body, or undefined once a 413 has been sent. */
async function readBounded(request: IncomingMessage, response: ServerResponse, limit: number) {
  try {
    return await readRawBody(request, limit);
  } catch (error) {
    if (!(error instanceof BodyTooLarge)) throw error;
    refuseOversized(request, response);
    return undefined;
  }
}

/** Builds the webhook handler. */
export function webhookRoute(options: WebhookRouteOptions): Handler {
  return async (request, response) => {
    const raw = await readBounded(request, response, options.maxBodyBytes);
    if (!raw) return;

    // Verify before parsing anything. Fail closed on a missing or wrong signature.
    if (!verifySignature(raw, header(request, "x-hub-signature-256"), options.secrets)) {
      options.log.warn("rejected webhook", { reason: "bad or missing signature" });
      return sendJson(response, 401, { error: "invalid signature" });
    }

    const deliveryId = header(request, "x-github-delivery");
    const eventName = header(request, "x-github-event");
    if (!deliveryId || !eventName) return sendJson(response, 400, { error: "missing delivery or event header" });

    const isNew = options.store.enqueue(deliveryId, eventName, raw.toString("utf8"), options.now());
    if (isNew) options.onAccepted();
    sendJson(response, 202, { accepted: true, duplicate: !isNew, deliveryId });
  };
}
