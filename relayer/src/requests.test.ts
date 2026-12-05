import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MAX_FACTS_LENGTH } from "./explain.js";
import { ExplainBodySchema, SimulateBodySchema, parseBody } from "./requests.js";

const body = (value: unknown) => Buffer.from(typeof value === "string" ? value : JSON.stringify(value));

describe("parseBody", () => {
  it("accepts a valid explain body and trims the facts", () => {
    assert.deepEqual(parseBody(body({ facts: "  Project lib-a.  " }), ExplainBodySchema), {
      ok: true,
      data: { facts: "Project lib-a." },
    });
  });

  it("rejects malformed JSON, missing, empty, non-string and oversized facts", () => {
    assert.deepEqual(parseBody(body("{nope"), ExplainBodySchema), { ok: false, error: "body must be JSON" });
    for (const bad of [{}, { facts: "   " }, { facts: 42 }, { facts: "x".repeat(MAX_FACTS_LENGTH + 1) }]) {
      const result = parseBody(body(bad), ExplainBodySchema);
      assert.equal(result.ok, false, JSON.stringify(bad).slice(0, 40));
      assert.match(result.ok ? "" : result.error, /^facts: /);
    }
  });

  it("defaults the demo repository and rejects unknown kinds or repositories", () => {
    assert.deepEqual(parseBody(body({ kind: "release" }), SimulateBodySchema), {
      ok: true,
      data: { kind: "release", repo: "acme/lib-a" },
    });
    assert.equal(parseBody(body({ kind: "deploy" }), SimulateBodySchema).ok, false);
    assert.equal(parseBody(body({ kind: "release", repo: "evil/repo" }), SimulateBodySchema).ok, false);
  });
});
