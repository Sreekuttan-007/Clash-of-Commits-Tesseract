import { BaseError } from "viem";
import { beforeEach, describe, expect, it } from "vitest";
import { decodeRevert, explainError } from "./errors";
import { explorerTxUrl, formatEth, shortHash } from "./format";
import { isHttpUrl, prUrlFor, rememberPr } from "./pr";

describe("pull request memory", () => {
  beforeEach(() => localStorage.clear());

  it("stores only the hash on-chain and remembers the URL locally", () => {
    const hash = rememberPr("  https://github.com/acme/project-b/pull/7  ");
    expect(hash).toMatch(/^0x[0-9a-f]{64}$/);
    expect(prUrlFor(hash)).toBe("https://github.com/acme/project-b/pull/7");
  });

  it("survives corrupted storage", () => {
    localStorage.setItem("kascade:pr-urls", "{not json");
    expect(prUrlFor("0x01")).toBeUndefined();
  });

  it("accepts plain http links too, and nothing without a scheme", () => {
    expect(isHttpUrl("http://localhost:3000/pr/1")).toBe(true);
    expect(isHttpUrl("github.com/acme")).toBe(false);
  });
});

describe("formatting", () => {
  it("formats ETH and hashes compactly", () => {
    expect(formatEth(0n)).toBe("0");
    expect(formatEth(123_456_789_000_000_000n)).toBe("0.1234");
    expect(shortHash(`0x${"ab".repeat(32)}`)).toBe("0xababab…ababab");
  });

  it("links a transaction only when an explorer is configured", () => {
    expect(explorerTxUrl(undefined, "0x01")).toBeUndefined();
    expect(explorerTxUrl("https://sepolia.etherscan.io/", "0x01")).toBe("https://sepolia.etherscan.io/tx/0x01");
  });
});

describe("errors", () => {
  it("explains a cancelled wallet request", () => {
    const rejected = Object.assign(new Error("denied"), { name: "UserRejectedRequestError" });
    const error = Object.assign(Object.create(BaseError.prototype) as BaseError, {
      shortMessage: "x",
      walk: (fn: (e: unknown) => boolean) => (fn(rejected) ? rejected : null),
    });
    expect(explainError(error)).toBe("Request cancelled in the wallet.");
  });

  it("falls back to the short message, a plain message, or a generic sentence", () => {
    const other = Object.assign(Object.create(BaseError.prototype) as BaseError, {
      shortMessage: "RPC down",
      walk: () => null,
    });
    expect(explainError(other)).toBe("RPC down");
    expect(explainError(new Error("boom"))).toBe("boom");
    expect(explainError("??")).toBe("Something went wrong.");
  });

  it("decodes nothing from data no contract defines", () => {
    expect(decodeRevert("0xdeadbeef")).toBeUndefined();
  });
});
