import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { config } from "./config.js";
import {
  buildReleasePayload,
  signGitHubPayload,
  toUpstreamEvent,
  verifyGitHubSignature,
  type GitHubReleasePayload,
} from "./github.js";
import { createOracle, RelayRejectedError } from "./oracle.js";

const MAX_BODY_BYTES = 1024 * 1024;
const KIND_NAMES = ["Patch", "Minor", "Major", "Critical"] as const;

const oracle = createOracle({
  rpcUrl: config.rpcUrl,
  chainId: config.chainId,
  adapter: config.deployment.adapter,
  oraclePrivateKey: config.oraclePrivateKey,
  relayerPrivateKey: config.relayerPrivateKey,
});

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

function readBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new HttpError(413, "Payload too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body, (_key, value) => (typeof value === "bigint" ? value.toString() : value)));
}

/** GitHub -> verify HMAC -> classify -> oracle signs -> relayer submits on-chain. */
async function handleGitHubWebhook(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const raw = await readBody(req);
  const signature = req.headers["x-hub-signature-256"];
  if (!verifyGitHubSignature(raw, typeof signature === "string" ? signature : undefined, config.webhookSecret)) {
    throw new HttpError(401, "Invalid webhook signature");
  }

  const eventName = req.headers["x-github-event"];
  if (eventName === "ping") return send(res, 200, { ok: true, message: "pong" });
  if (eventName !== "release") return send(res, 202, { ignored: true, reason: `event "${String(eventName)}"` });

  let payload: GitHubReleasePayload;
  try {
    payload = JSON.parse(raw.toString("utf8")) as GitHubReleasePayload;
  } catch {
    throw new HttpError(400, "Body is not valid JSON");
  }

  const event = toUpstreamEvent(payload);
  if (!event) return send(res, 202, { ignored: true, reason: `release action "${payload.action}"` });

  const result = await oracle.relay(event);
  console.log(
    `[relay] ${payload.repository.full_name}@${payload.release.tag_name} kind=${KIND_NAMES[event.kind]} tx=${result.txHash}`,
  );
  send(res, 200, { ...event, ...result, relayed: true, repo: payload.repository.full_name, kind: KIND_NAMES[event.kind] });
}

/**
 * Demo only: builds a signed GitHub payload and sends it through the real webhook
 * route over HTTP, so the demo exercises exactly the production path.
 */
async function handleDemoRelease(req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (!config.demoMode) throw new HttpError(404, "Not found");
  const input = JSON.parse((await readBody(req)).toString("utf8") || "{}") as {
    repo?: string;
    tag?: string;
    notes?: string;
  };
  const payload = buildReleasePayload({
    repo: input.repo ?? "acme/lib-a",
    tag: input.tag ?? "v2.0.0",
    notes: input.notes ?? "[critical] Removes the deprecated v1 API.",
  });
  const body = JSON.stringify(payload);
  const response = await fetch(`http://127.0.0.1:${config.port}/webhooks/github`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-github-event": "release",
      "x-hub-signature-256": signGitHubPayload(body, config.webhookSecret),
    },
    body,
  });
  send(res, response.status, await response.json());
}

const server = createServer((req, res) => {
  res.setHeader("access-control-allow-origin", config.allowedOrigin);
  res.setHeader("access-control-allow-headers", "content-type");
  res.setHeader("access-control-allow-methods", "GET,POST,OPTIONS");
  if (req.method === "OPTIONS") {
    res.writeHead(204).end();
    return;
  }

  const route = `${req.method} ${req.url?.split("?")[0]}`;
  const handler =
    route === "POST /webhooks/github"
      ? handleGitHubWebhook
      : route === "POST /demo/release"
        ? handleDemoRelease
        : route === "GET /health"
          ? async (_req: IncomingMessage, r: ServerResponse) =>
              send(r, 200, { ok: true, oracle: oracle.oracleAddress, adapter: config.deployment.adapter, demoMode: config.demoMode })
          : null;

  if (!handler) return send(res, 404, { error: "Not found" });

  handler(req, res).catch((error: unknown) => {
    if (error instanceof HttpError) return send(res, error.status, { error: error.message });
    if (error instanceof RelayRejectedError) {
      const status = error.reason === "EventAlreadyConsumed" ? 409 : 422;
      return send(res, status, { error: error.message, reason: error.reason });
    }
    console.error(error);
    send(res, 502, { error: "Could not relay the event on-chain" });
  });
});

server.listen(config.port, () => {
  console.log(`Relayer listening on http://localhost:${config.port}`);
  console.log(`  oracle  ${oracle.oracleAddress}`);
  console.log(`  relayer ${oracle.relayerAddress}`);
  console.log(`  adapter ${config.deployment.adapter}${config.demoMode ? "  (demo mode on)" : ""}`);
});
