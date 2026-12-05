import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { evictOldest } from "./boundedMap.js";

describe("evictOldest", () => {
  it("leaves a map within its limit untouched", () => {
    const map = new Map([
      ["a", 1],
      ["b", 2],
    ]);
    evictOldest(map, 2);
    assert.deepEqual([...map.keys()], ["a", "b"]);
  });

  it("drops the oldest entries first until the map fits", () => {
    const map = new Map([
      ["a", 1],
      ["b", 2],
      ["c", 3],
      ["d", 4],
    ]);
    evictOldest(map, 2);
    assert.deepEqual([...map.keys()], ["c", "d"]);
  });

  it("treats a re-inserted key as the newest", () => {
    const map = new Map([
      ["a", 1],
      ["b", 2],
    ]);
    map.delete("a");
    map.set("a", 1);
    map.set("c", 3);
    evictOldest(map, 2);
    assert.deepEqual([...map.keys()], ["a", "c"]);
  });

  it("empties the map for a limit of zero", () => {
    const map = new Map([["a", 1]]);
    evictOldest(map, 0);
    assert.equal(map.size, 0);
  });
});
