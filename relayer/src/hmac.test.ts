import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { signPayload, verifySignature } from "./hmac.js";

const SECRET = "current-webhook-secret";
const PREVIOUS = "previous-webhook-secret";
const body = Buffer.from('{"action":"published","release":{"id":1}}');

describe("verifySignature", () => {
  it("accepts a valid signature", () => {
    assert.equal(verifySignature(body, signPayload(body, SECRET), [SECRET]), true);
  });

  it("matches GitHub's documented example", () => {
    // From GitHub's "Validating webhook deliveries" documentation.
    const payload = Buffer.from("Hello, World!");
    const header = "sha256=757107ea0eb2509fc211221cce984b8a37570b6d7586c22c46f4379c8b043e17";
    assert.equal(verifySignature(payload, header, ["It's a Secret to Everybody"]), true);
  });

  it("rejects a tampered body", () => {
    const header = signPayload(body, SECRET);
    assert.equal(verifySignature(Buffer.from('{"action":"published","release":{"id":2}}'), header, [SECRET]), false);
  });

  it("rejects a re-serialised body: the HMAC covers raw bytes, not parsed JSON", () => {
    const header = signPayload(body, SECRET);
    const reserialised = Buffer.from(JSON.stringify(JSON.parse(body.toString()), null, 2));
    assert.equal(verifySignature(reserialised, header, [SECRET]), false);
  });

  it("rejects a signature made with another secret", () => {
    assert.equal(verifySignature(body, signPayload(body, "attacker"), [SECRET]), false);
  });

  it("fails closed when the header is missing", () => {
    assert.equal(verifySignature(body, undefined, [SECRET]), false);
  });

  it("rejects malformed headers", () => {
    const good = signPayload(body, SECRET);
    for (const header of [
      "",
      "sha256=",
      "sha256=abc",
      good.replace("sha256=", "sha1="),
      `${good}00`,
      good.slice(0, -2),
    ]) {
      assert.equal(verifySignature(body, header, [SECRET]), false, header);
    }
  });

  it("fails closed when no secret is configured", () => {
    assert.equal(verifySignature(body, signPayload(body, ""), []), false);
    assert.equal(verifySignature(body, signPayload(body, ""), [""]), false);
  });

  it("accepts the previous secret during rotation, and only the listed ones", () => {
    const old = signPayload(body, PREVIOUS);
    assert.equal(verifySignature(body, old, [SECRET, PREVIOUS]), true);
    assert.equal(verifySignature(body, old, [SECRET]), false, "once rotation ends the old secret stops working");
  });

  it("accepts an upper-case hex signature", () => {
    const header = signPayload(body, SECRET);
    assert.equal(verifySignature(body, `sha256=${header.slice(7).toUpperCase()}`, [SECRET]), true);
  });
});
