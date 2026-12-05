import { createHmac, timingSafeEqual } from "node:crypto";

const SIGNATURE_FORMAT = /^sha256=([0-9a-f]{64})$/i;

/** `sha256=<hex>`: the HMAC-SHA256 of `rawBody`, in the format of GitHub's X-Hub-Signature-256 header. */
export function signPayload(rawBody: Buffer | string, secret: string): string {
  return `sha256=${createHmac("sha256", secret).update(rawBody).digest("hex")}`;
}

/**
 * Checks a webhook signature against the raw request bytes.
 *
 * - Fails closed: a missing or malformed header, or an empty secret list, is rejected.
 * - Constant time: compares with `timingSafeEqual`, and tries every secret without
 *   short-circuiting, so timing reveals neither which secret matched nor how many bytes agreed.
 * - Rotation: pass the current secret and the previous one; either is accepted.
 *
 * The body must be the exact bytes GitHub sent. Never pass re-serialised JSON.
 */
export function verifySignature(rawBody: Buffer, header: string | undefined, secrets: readonly string[]): boolean {
  const hex = header === undefined ? undefined : SIGNATURE_FORMAT.exec(header)?.[1];
  if (hex === undefined || secrets.length === 0) return false;

  const received = Buffer.from(hex, "hex");
  let valid = false;
  for (const secret of secrets) {
    if (secret.length === 0) continue;
    const expected = createHmac("sha256", secret).update(rawBody).digest();
    valid = timingSafeEqual(expected, received) || valid;
  }
  return valid;
}
