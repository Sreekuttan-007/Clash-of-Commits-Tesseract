/**
 * Small HTTP helpers shared by the relayer's routes: bounded body reading, JSON replies, header
 * access and the browser origin check.
 */
import type { IncomingMessage, ServerResponse } from "node:http";

/** A route handler: it answers on `response` and may be async. */
export type Handler = (request: IncomingMessage, response: ServerResponse) => void | Promise<void>;

/** Thrown by {@link readRawBody} once a body passes its size limit. */
export class BodyTooLarge extends Error {}

/**
 * Reads the request body as raw bytes, because the HMAC covers the bytes, not parsed JSON.
 * Past `limit` it stops buffering (so a huge upload cannot exhaust memory) and rejects.
 */
export function readRawBody(request: IncomingMessage, limit: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    request.on("data", (chunk: Buffer) => {
      if (size > limit) return;
      size += chunk.length;
      if (size > limit) {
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

/** Writes a JSON reply with the given status. */
export function sendJson(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(body));
}

/** One request header as a string (the first value when it was sent more than once). */
export function header(request: IncomingMessage, name: string): string | undefined {
  const value = request.headers[name];
  return Array.isArray(value) ? value[0] : value;
}

/**
 * A web page on another site may not drive this relayer from a visitor's browser. Requests
 * without an Origin header (curl, scripts, server-to-server) are not browser cross-site calls.
 */
export function originAllowed(request: IncomingMessage, corsOrigin: string): boolean {
  const origin = header(request, "origin");
  return !origin || corsOrigin === "*" || origin === corsOrigin;
}
