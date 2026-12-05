/**
 * Drops the oldest entries until `map` holds at most `limit`. A Map iterates in insertion order,
 * so the first keys are the oldest; callers that re-insert on use get least-recently-used eviction.
 * Used by the explain cache and the rate limiter so neither can grow without bound.
 */
export function evictOldest<K, V>(map: Map<K, V>, limit: number): void {
  for (const key of map.keys()) {
    if (map.size <= limit) return;
    map.delete(key);
  }
}
