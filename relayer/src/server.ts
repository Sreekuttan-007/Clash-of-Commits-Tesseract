/**
 * The relayer's HTTP server: a route table, security headers on every reply, CORS preflight for
 * the browser-facing paths, and a 500 for anything that throws. The routes live in `routes/`.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { Explainer } from "./explain.js";
import { sendJson, type Handler } from "./http.js";
import type { Logger } from "./logger.js";
import type { RateLimiter } from "./rateLimit.js";
import { demoRoutes, type DemoMode } from "./routes/demo.js";
import { explainRoute } from "./routes/explain.js";
import { webhookRoute } from "./routes/webhook.js";
import type { DeliveryStore } from "./store.js";

/** Everything the HTTP server needs: the queue, secrets, logger, CORS origin and optional features. */
export interface ServerOptions {
  store: DeliveryStore;
  /** Called after a delivery is queued, so the worker can pick it up immediately. */
  onAccepted: () => void;
  /** Current secret first, previous secret second (during rotation). */
  secrets: readonly string[];
  log: Logger;
  /** Origin allowed to call the read and demo endpoints from a browser. */
  corsOrigin: string;
  /** Enables POST /dev/simulate and /dev/reset. Never enable on a public deployment. */
  demo?: DemoMode;
  /** Enables POST /explain (the graph's AI helper). Absent when no GROQ_API_KEY is set. */
  explain?: Explainer;
  /** Caps /explain calls per client address, so the endpoint cannot drain the model quota. */
  explainLimiter?: RateLimiter;
  maxBodyBytes?: number;
  now?: () => number;
}

/** Paths a browser may call cross-origin; their CORS preflight is answered with 204. */
const CORS_PATHS = new Set(["/dev/simulate", "/dev/reset", "/deliveries", "/explain"]);
const DEFAULT_MAX_BODY = 1_048_576; // 1 MiB; GitHub caps payloads at 25 MB but ours are tiny
const RECENT_DELIVERIES = 20;

/** A JSON API: nothing here should ever be rendered, framed, sniffed as HTML or cached. */
function setSecurityHeaders(response: ServerResponse, corsOrigin: string): void {
  response.setHeader("x-content-type-options", "nosniff");
  response.setHeader("content-security-policy", "default-src 'none'; frame-ancestors 'none'");
  response.setHeader("x-frame-options", "DENY");
  response.setHeader("referrer-policy", "no-referrer");
  response.setHeader("cache-control", "no-store");
  response.setHeader("access-control-allow-origin", corsOrigin);
  response.setHeader("access-control-allow-headers", "content-type");
  response.setHeader("access-control-allow-methods", "GET,POST,OPTIONS");
}

/** Every route the relayer answers, keyed by "METHOD /path". Anything else is a 404. */
function routeTable(options: ServerOptions): Record<string, Handler> {
  const { store, log, corsOrigin } = options;
  const now = options.now ?? Date.now;
  const maxBodyBytes = options.maxBodyBytes ?? DEFAULT_MAX_BODY;
  return {
    "POST /webhooks/github": webhookRoute({ ...options, maxBodyBytes, now }),
    "POST /explain": explainRoute({ explain: options.explain, corsOrigin, log, limiter: options.explainLimiter }),
    ...demoRoutes({ demo: options.demo, store, secret: options.secrets[0] ?? "", corsOrigin, log, maxBodyBytes, now }),
    "GET /deliveries": (_request, response) =>
      sendJson(response, 200, { deliveries: store.recent(RECENT_DELIVERIES), counts: store.countByStatus() }),
    "GET /healthz": (_request, response) => sendJson(response, 200, { ok: true }),
  };
}

/** Runs the matching handler, answers a CORS preflight, or sends a 404. */
async function dispatch(
  routes: Record<string, Handler>,
  route: string,
  request: IncomingMessage,
  response: ServerResponse,
) {
  const handler = routes[route];
  if (handler) return handler(request, response);
  if (request.method === "OPTIONS" && CORS_PATHS.has(route.slice("OPTIONS ".length))) {
    response.writeHead(204).end();
    return;
  }
  sendJson(response, 404, { error: "not found" });
}

/** Creates the relayer's HTTP server (not yet listening). */
export function createRelayerServer(options: ServerOptions): Server {
  const routes = routeTable(options);
  return createServer((request, response) => {
    setSecurityHeaders(response, options.corsOrigin);
    const route = `${request.method} ${new URL(request.url ?? "/", "http://relayer").pathname}`;
    dispatch(routes, route, request, response).catch((error: unknown) => {
      options.log.error("request failed", { route, error: error instanceof Error ? error.message : String(error) });
      if (!response.headersSent) sendJson(response, 500, { error: "internal error" });
    });
  });
}
