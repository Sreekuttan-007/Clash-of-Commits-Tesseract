import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BaseError, ContractFunctionRevertedError } from "viem";
import { classifySubmitError } from "./chain.js";

/** A viem error tree whose revert carries `errorName`, as viem builds it from a decoded custom error. */
function reverted(errorName: string | undefined): BaseError {
  const revert = Object.assign(
    Object.create(ContractFunctionRevertedError.prototype) as ContractFunctionRevertedError,
    {
      data: errorName ? { errorName } : undefined,
      reason: undefined,
    },
  );
  return Object.assign(Object.create(BaseError.prototype) as BaseError, {
    message: "execution reverted\nmore detail",
    walk: (fn: (e: unknown) => boolean) => (fn(revert) ? revert : null),
  });
}

describe("classifySubmitError", () => {
  it("treats an already-processed event as a duplicate, not a failure", () => {
    assert.equal(classifySubmitError(reverted("EventAlreadyProcessed")).failure, "duplicate");
  });

  it("gives up on reverts that a retry cannot fix", () => {
    for (const name of ["UnknownRepository", "InvalidEvent", "UnauthorizedSigner"]) {
      const error = classifySubmitError(reverted(name));
      assert.equal(error.failure, "permanent", name);
      assert.match(error.message, new RegExp(name));
    }
  });

  it("retries an expired deadline (a fresh signature gets a new one) and unknown reverts", () => {
    assert.equal(classifySubmitError(reverted("DeadlineExpired")).failure, "transient");
    assert.equal(classifySubmitError(reverted(undefined)).message, "contract reverted: reverted");
  });

  it("retries network errors, keeping only the first line of the message", () => {
    const error = classifySubmitError(new Error("fetch failed\nECONNREFUSED 127.0.0.1:8545"));
    assert.equal(error.failure, "transient");
    assert.equal(error.message, "fetch failed");
    assert.equal(classifySubmitError("weird").message, "submission failed");
  });
});
