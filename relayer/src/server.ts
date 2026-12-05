import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { verifySignature } from "./hmac.js";
import { InvalidFacts, MAX_FACTS_LENGTH, type Explainer } from "./explain.js";
import type { Logger } from "./logger.js";
import { createRateLimiter, type RateLimiter } from "./rateLimit.js";
import { ExplainBodySchema, SimulateBodySchema, parseBody } from "./requests.js";
import { buildSimulation, sendSignedWebhook } from "./simulate.js";
import type { DeliveryStore } from "./store.js";

export interface ServerOptions {
  store: DeliveryStore;
  /** Called after a delivery is queued, so the worker can pick it up immediately. */
  onAccepted: () => void;
  /** Current secret first, previous secret second (during rotation). */
  secrets: readonly string[];
  log: Logger;
  /** Origin allowed to call the read and demo endpoints from a browser. */
  corsOrigin: string;
  /** Enables POST /dev/simulate. Never enable on a public deployment. */
  demo?: {
    baseUrl: string;
    /** Rolls a local chain back to its freshly seeded state. Absent when the chain cannot snapshot. */
    reset?: () => Promise<void>;
  };
  /** Enables POST /explain (the graph's AI helper). Absent when no GROQ_API_KEY is set. */
  explain?: Explainer;
  /** Caps /explain calls per client address, so the endpoint cannot drain the model quota. */
  explainLimiter?: RateLimiter;
  maxBodyBytes?: number;
  now?: () => number;
}

/** /explain allows 20 requests per client per minute; a refused client is told to wait 10 s. */
const EXPLAIN_RATE_LIMIT = 20;
const EXPLAIN_RATE_WINDOW_MS = 60_000;
const RETRY_AFTER_SECONDS = 10;
/** Room for the largest valid facts string once JSON-escaped. */
const MAX_EXPLAIN_BODY_BYTES = MAX_FACTS_LENGTH * 4;

/** Paths a browser may call cross-origin; their CORS preflight is answered with 204. */
const CORS_PATHS = new Set(["/dev/simulate", "/dev/reset", "/deliveries", "/explain"]);

/** Why a request was turned away, as an HTTP status and a short message. */
interface Refusal {
  status: number;
  error: string;
  retryAfter?: number;
}

const DEFAULT_MAX_BODY = 1_048_576; // 1 MiB; GitHub caps payloads at 25 MB but ours are tiny

class BodyTooLarge extends Error {}

/**
 * Reads the request body as raw bytes, because the HMAC covers the bytes, not parsed JSON.
 * Past `limit` it stops buffering (so a huge upload cannot exhaust memory) and rejects.
 */
function readRawBody(request: IncomingMessage, limit: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let exceeded = false;
    request.on("data", (chunk: Buffer) => {
      if (exceeded) return;
      size += chunk.length;
      if (size > limit) {
        exceeded = true;
        chunks.length = 0;
        reject(new BodyTooLarge());
        return;
      }
      chunks.push(chunk);
    });
    request.on("end", () => resolve(Buffer.concat(chunks)));
    request.on("error", reject);
  });
}

function sendJson(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(body));
}

const header = (request: IncomingMessage, name: string): string | undefined => {
  const value = request.headers[name];
  return Array.isArray(value) ? value[0] : value;
};

/**
 * The webhook receiver. For a GitHub delivery it does exactly four things, quickly:
 * verify the HMAC over the raw bytes, record the delivery id durably, answer 202, and leave
 * the rest to the background worker. GitHub gives up after about 10 seconds and never retries.
 */
export function createRelayerServer(options: ServerOptions): Server {
  const { store, secrets, log, demo } = options;
  const now = options.now ?? Date.now;
  const maxBody = options.maxBodyBytes ?? DEFAULT_MAX_BODY;

  async function handleWebhook(request: IncomingMessage, response: ServerResponse): Promise<void> {
    let raw: Buffer;
    try {
      raw = await readRawBody(request, maxBody);
    } catch (error) {
      if (error instanceof BodyTooLarge) {
        // Answer first, then drop the connection so the rest of the upload is discarded.
        response.setHeader("connection", "close");
        response.on("finish", () => request.destroy());
        return sendJson(response, 413, { error: "payload too large" });
      }
      throw error;
    }

    // Verify before parsing anything. Fail closed on a missing or wrong signature.
    if (!verifySignature(raw, header(request, "x-hub-signature-256"), secrets)) {
      log.warn("rejected webhook", { reason: "bad or missing signature" });
      return sendJson(response, 401, { error: "invalid signature" });
    }

    const deliveryId = header(request, "x-github-delivery");
    const eventName = header(request, "x-github-event");
    if (!deliveryId || !eventName) return sendJson(response, 400, { error: "missing delivery or event header" });

    const isNew = store.enqueue(deliveryId, eventName, raw.toString("utf8"), now());
    if (isNew) options.onAccepted();
    sendJson(response, 202, { accepted: true, duplicate: !isNew, deliveryId });
  }

  /**
   * A web page on another site may not drive this relayer from a visitor's browser. Requests
   * without an Origin header (curl, scripts, server-to-server) are not browser cross-site calls.
   */
  function originAllowed(request: IncomingMessage): boolean {
    const origin = header(request, "origin");
    return !origin || options.corsOrigin === "*" || origin === options.corsOrigin;
  }

  /** POST /dev/reset: back to the seeded demo, with an empty delivery queue. */
  async function handleReset(request: IncomingMessage, response: ServerResponse): Promise<void> {
    if (!demo) return sendJson(response, 404, { error: "not found" });
    if (!originAllowed(request)) return sendJson(response, 403, { error: "origin not allowed" });
    if (!demo.reset) return sendJson(response, 501, { error: "this chain cannot be reset (snapshots unsupported)" });
    await demo.reset();
    store.clear();
    log.info("demo reset to the seeded state");
    sendJson(response, 200, { ok: true });
  }

  async function handleSimulation(request: IncomingMessage, response: ServerResponse): Promise<void> {
    if (!demo) return sendJson(response, 404, { error: "not found" });
    if (!originAllowed(request)) return sendJson(response, 403, { error: "origin not allowed" });

    const body = parseBody(await readRawBody(request, maxBody), SimulateBodySchema);
    if (!body.ok)
      return sendJson(response, 400, {
        error: `${body.error} (kind must be release|advisory, repo a demo repository)`,
      });

    // A real webhook: signed with the current secret and sent over HTTP to our own receiver.
    const webhook = buildSimulation(body.data.kind, body.data.repo, now());
    const result = await sendSignedWebhook(`${demo.baseUrl}/webhooks/github`, secrets[0]!, webhook);
    sendJson(response, result.status === 202 ? 200 : 502, result);
  }

  const explainLimiter =
    options.explainLimiter ?? createRateLimiter({ capacity: EXPLAIN_RATE_LIMIT, windowMs: EXPLAIN_RATE_WINDOW_MS });

  /** Configuration, origin and rate limit, checked in that order. Undefined when the request may proceed. */
  function explainRefusal(request: IncomingMessage): Refusal | undefined {
    if (!options.explain) return { status: 503, error: "AI helper not configured" };
    // A browser on another site cannot use this relayer's model key; curl is covered by the rate limit.
    if (!originAllowed(request)) return { status: 403, error: "origin not allowed" };
    if (!explainLimiter.take(request.socket.remoteAddress ?? "unknown")) {
      return { status: 429, error: "too many requests", retryAfter: RETRY_AFTER_SECONDS };
    }
    return undefined;
  }

  async function handleExplain(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const refusal = explainRefusal(request);
    if (refusal) {
      if (refusal.retryAfter) response.setHeader("retry-after", String(refusal.retryAfter));
      return sendJson(response, refusal.status, { error: refusal.error });
    }

    let raw: Buffer;
    try {
      raw = await readRawBody(request, MAX_EXPLAIN_BODY_BYTES);
    } catch (error) {
      if (error instanceof BodyTooLarge) return sendJson(response, 413, { error: "body too large" });
      throw error;
    }
    const body = parseBody(raw, ExplainBodySchema);
    if (!body.ok) return sendJson(response, 400, { error: body.error });

    try {
      sendJson(response, 200, { text: await options.explain!(body.data.facts) });
    } catch (error) {
      if (error instanceof InvalidFacts) return sendJson(response, 400, { error: error.message });
      log.warn("explain failed", { error: error instanceof Error ? error.message : String(error) });
      sendJson(response, 502, { error: "AI helper unavailable" });
    }
  }

  type Handler = (request: IncomingMessage, response: ServerResponse) => void | Promise<void>;
  /** Every route the relayer answers. Anything else is a 404. */
  const routes: Record<string, Handler> = {
    "POST /webhooks/github": handleWebhook,
    "POST /explain": handleExplain,
    "POST /dev/reset": handleReset,
    "POST /dev/simulate": handleSimulation,
    "GET /deliveries": (_request, response) =>
      sendJson(response, 200, { deliveries: store.recent(20), counts: store.countByStatus() }),
    "GET /healthz": (_request, response) => sendJson(response, 200, { ok: true }),
  };

  return createServer((request, response) => {
    // A JSON API: nothing here should ever be rendered, framed, sniffed as HTML or cached.
    response.setHeader("x-content-type-options", "nosniff");
    response.setHeader("content-security-policy", "default-src 'none'; frame-ancestors 'none'");
    response.setHeader("x-frame-options", "DENY");
    response.setHeader("referrer-policy", "no-referrer");
    response.setHeader("cache-control", "no-store");
    response.setHeader("access-control-allow-origin", options.corsOrigin);
    response.setHeader("access-control-allow-headers", "content-type");
    response.setHeader("access-control-allow-methods", "GET,POST,OPTIONS");

    const route = `${request.method} ${new URL(request.url ?? "/", "http://relayer").pathname}`;
    const handler = routes[route];
    const run = async (): Promise<void> => {
      if (handler) return handler(request, response);
      if (request.method === "OPTIONS" && CORS_PATHS.has(route.slice("OPTIONS ".length))) {
        response.writeHead(204).end();
        return;
      }
      sendJson(response, 404, { error: "not found" });
    };

    run().catch((error: unknown) => {
      log.error("request failed", { route, error: error instanceof Error ? error.message : String(error) });
      if (!response.headersSent) sendJson(response, 500, { error: "internal error" });
    });
  });
}
