import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createRateLimiter } from "./rateLimit.js";

describe("createRateLimiter", () => {
  it("allows a burst up to capacity, then refuses until tokens refill", () => {
    let t = 0;
    const limiter = createRateLimiter({ capacity: 3, windowMs: 3_000, now: () => t });
    assert.deepEqual(
      [1, 2, 3, 4].map(() => limiter.take("a")),
      [true, true, true, false],
    );
    t += 1_000; // one token back
    assert.equal(limiter.take("a"), true);
    assert.equal(limiter.take("a"), false);
  });

  it("keeps callers apart", () => {
    const limiter = createRateLimiter({ capacity: 1, windowMs: 1_000, now: () => 0 });
    assert.equal(limiter.take("a"), true);
    assert.equal(limiter.take("b"), true);
    assert.equal(limiter.take("a"), false);
  });

  it("forgets the oldest callers past maxKeys", () => {
    const limiter = createRateLimiter({ capacity: 1, windowMs: 1_000, now: () => 0, maxKeys: 2 });
    limiter.take("a");
    limiter.take("b");
    limiter.take("c"); // evicts "a"
    assert.equal(limiter.take("a"), true, "a starts over with a full bucket");
  });
});
