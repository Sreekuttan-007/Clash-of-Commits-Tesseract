import { evictOldest } from "./boundedMap.js";

/** A small per-key token bucket: `capacity` requests, refilled evenly over `windowMs`. */
export interface RateLimiter {
  /** True when the caller may proceed; false when they should be told to slow down. */
  take(key: string): boolean;
}

/** A fixed-window limiter: `capacity` takes per key per window. */
export function createRateLimiter({
  capacity,
  windowMs,
  now = Date.now,
  maxKeys = 1_000,
}: {
  capacity: number;
  windowMs: number;
  now?: () => number;
  /** Oldest keys are forgotten past this many, so a flood of addresses cannot grow memory. */
  maxKeys?: number;
}): RateLimiter {
  const buckets = new Map<string, { tokens: number; at: number }>();
  const perMs = capacity / windowMs;

  return {
    take(key) {
      const t = now();
      const bucket = buckets.get(key) ?? { tokens: capacity, at: t };
      bucket.tokens = Math.min(capacity, bucket.tokens + (t - bucket.at) * perMs);
      bucket.at = t;
      buckets.delete(key); // re-insert so the map stays ordered oldest-first
      buckets.set(key, bucket);
      evictOldest(buckets, maxKeys);
      if (bucket.tokens < 1) return false;
      bucket.tokens -= 1;
      return true;
    },
  };
}
