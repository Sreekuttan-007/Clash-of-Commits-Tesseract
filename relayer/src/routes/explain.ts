/**
 * POST /explain: the graph's AI helper. Checked in order: configured, same-site browser, rate
 * limit, body size, body schema. The model only rephrases facts the browser computed; failures
 * answer 502 so the client falls back to its deterministic summary.
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import { InvalidFacts, MAX_FACTS_LENGTH, type Explainer } from "../explain.js";
import { BodyTooLarge, originAllowed, readRawBody, sendJson, type Handler } from "../http.js";
import type { Logger } from "../logger.js";
import { createRateLimiter, type RateLimiter } from "../rateLimit.js";
import { ExplainBodySchema, parseBody } from "../requests.js";

/** /explain allows 20 requests per client per minute; a refused client is told to wait 10 s. */
const EXPLAIN_RATE_LIMIT = 20;
const EXPLAIN_RATE_WINDOW_MS = 60_000;
const RETRY_AFTER_SECONDS = 10;
/** Room for the largest valid facts string once JSON-escaped. */
const MAX_EXPLAIN_BODY_BYTES = MAX_FACTS_LENGTH * 4;

export interface ExplainRouteOptions {
  /** Absent when no GROQ_API_KEY is set: the route then answers 503. */
  explain: Explainer | undefined;
  corsOrigin: string;
  log: Logger;
  /** Caps calls per client address, so the endpoint cannot drain the model quota. */
  limiter?: RateLimiter;
}

/** Why a request was turned away, as an HTTP status and a short message. */
interface Refusal {
  status: number;
  error: string;
  retryAfter?: number;
}

/** The facts string from a valid body, or the refusal to send. */
async function readFacts(request: IncomingMessage): Promise<{ facts: string } | Refusal> {
  try {
    const body = parseBody(await readRawBody(request, MAX_EXPLAIN_BODY_BYTES), ExplainBodySchema);
    return body.ok ? { facts: body.data.facts } : { status: 400, error: body.error };
  } catch (error) {
    if (error instanceof BodyTooLarge) return { status: 413, error: "body too large" };
    throw error;
  }
}

function refuse(response: ServerResponse, refusal: Refusal): void {
  if (refusal.retryAfter) response.setHeader("retry-after", String(refusal.retryAfter));
  sendJson(response, refusal.status, { error: refusal.error });
}

/** Asks the model and answers; a model failure is a 502, invalid facts a 400. */
async function answer(explain: Explainer, facts: string, response: ServerResponse, log: Logger): Promise<void> {
  try {
    sendJson(response, 200, { text: await explain(facts) });
  } catch (error) {
    if (error instanceof InvalidFacts) return sendJson(response, 400, { error: error.message });
    log.warn("explain failed", { error: error instanceof Error ? error.message : String(error) });
    sendJson(response, 502, { error: "AI helper unavailable" });
  }
}

/** Builds the explain handler. */
export function explainRoute(options: ExplainRouteOptions): Handler {
  const limiter =
    options.limiter ?? createRateLimiter({ capacity: EXPLAIN_RATE_LIMIT, windowMs: EXPLAIN_RATE_WINDOW_MS });

  /** Configuration, origin and rate limit, checked in that order. Undefined when the request may proceed. */
  const refusalFor = (request: IncomingMessage): Refusal | undefined => {
    if (!options.explain) return { status: 503, error: "AI helper not configured" };
    // A browser on another site cannot use this relayer's model key; curl is covered by the rate limit.
    if (!originAllowed(request, options.corsOrigin)) return { status: 403, error: "origin not allowed" };
    if (!limiter.take(request.socket.remoteAddress ?? "unknown"))
      return { status: 429, error: "too many requests", retryAfter: RETRY_AFTER_SECONDS };
    return undefined;
  };

  return async (request, response) => {
    const refusal = refusalFor(request);
    if (refusal) return refuse(response, refusal);
    const body = await readFacts(request);
    if ("status" in body) return refuse(response, body);
    // refusalFor answered 503 when no explainer is configured, so one is always present here.
    if (options.explain) await answer(options.explain, body.facts, response, options.log);
  };
}
