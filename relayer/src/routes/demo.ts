/**
 * The local demo's endpoints: POST /dev/simulate sends the relayer a real, signed webhook, and
 * POST /dev/reset rolls the chain back to its seeded snapshot. Both exist only in demo mode and
 * refuse browsers on other sites.
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import { originAllowed, readRawBody, sendJson, type Handler } from "../http.js";
import type { Logger } from "../logger.js";
import { SimulateBodySchema, parseBody } from "../requests.js";
import { buildSimulation, sendSignedWebhook } from "../simulate.js";
import type { DeliveryStore } from "../store.js";

/** Demo-only features: where to send simulated webhooks and how to reset the chain. */
export interface DemoMode {
  baseUrl: string;
  /** Rolls a local chain back to its freshly seeded state. Absent when the chain cannot snapshot. */
  reset?: () => Promise<void>;
}

/** What the demo routes need. */
export interface DemoRouteOptions {
  demo: DemoMode | undefined;
  store: DeliveryStore;
  /** The secret used to sign simulated webhooks (the current one). */
  secret: string;
  corsOrigin: string;
  log: Logger;
  maxBodyBytes: number;
  now: () => number;
}

/** Wraps a demo handler: 404 outside demo mode, 403 for a browser on another site. */
function guarded(
  options: DemoRouteOptions,
  handle: (demo: DemoMode, request: IncomingMessage, response: ServerResponse) => Promise<void>,
): Handler {
  return async (request, response) => {
    if (!options.demo) return sendJson(response, 404, { error: "not found" });
    if (!originAllowed(request, options.corsOrigin)) return sendJson(response, 403, { error: "origin not allowed" });
    await handle(options.demo, request, response);
  };
}

/** Builds the two demo routes, keyed as the router expects. */
export function demoRoutes(options: DemoRouteOptions): Record<string, Handler> {
  const simulate = guarded(options, async (demo, request, response) => {
    const body = parseBody(await readRawBody(request, options.maxBodyBytes), SimulateBodySchema);
    if (!body.ok)
      return sendJson(response, 400, {
        error: `${body.error} (kind must be release|advisory, repo a demo repository)`,
      });
    // A real webhook: signed with the current secret and sent over HTTP to our own receiver.
    const webhook = buildSimulation(body.data.kind, body.data.repo, options.now());
    const result = await sendSignedWebhook(`${demo.baseUrl}/webhooks/github`, options.secret, webhook);
    sendJson(response, result.status === 202 ? 200 : 502, result);
  });

  const reset = guarded(options, async (demo, _request, response) => {
    if (!demo.reset) return sendJson(response, 501, { error: "this chain cannot be reset (snapshots unsupported)" });
    await demo.reset();
    options.store.clear();
    options.log.info("demo reset to the seeded state");
    sendJson(response, 200, { ok: true });
  });

  return { "POST /dev/simulate": simulate, "POST /dev/reset": reset };
}
