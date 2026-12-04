import { describe, expect, it } from "vitest";
import { addressProgress, isPasteJump, linkedBlocks } from "./chainProgress";

const FULL = "0x90F79bf6EB2c4f870365E785982E1f101E93b906";

describe("addressProgress", () => {
  it("is 0 when empty or not an address", () => {
    expect(addressProgress("")).toBe(0);
    expect(addressProgress("hello")).toBe(0);
    expect(addressProgress("0")).toBe(0);
  });

  it("counts valid hex characters after 0x", () => {
    expect(addressProgress("0x")).toBe(0);
    expect(addressProgress("0x90F7")).toBeCloseTo(4 / 40);
    expect(addressProgress(FULL)).toBe(1);
  });

  it("stops counting at the first invalid character and caps at a full address", () => {
    expect(addressProgress("0x12zz34")).toBeCloseTo(2 / 40);
    expect(addressProgress(`${FULL}abcd`)).toBe(1);
  });
});

describe("linkedBlocks", () => {
  it("maps progress onto the block count", () => {
    expect(linkedBlocks(0, 28)).toBe(0);
    expect(linkedBlocks(0.5, 28)).toBe(14);
    expect(linkedBlocks(1, 28)).toBe(28);
    expect(linkedBlocks(2, 28)).toBe(28);
  });
});

describe("isPasteJump", () => {
  it("treats a big single change as a paste", () => {
    expect(isPasteJump("", FULL)).toBe(true);
    expect(isPasteJump("0x90", "0x90F")).toBe(false);
  });
});
