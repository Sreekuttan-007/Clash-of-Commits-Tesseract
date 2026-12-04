import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { recoverTypedDataAddress, type Hex } from "viem";
import { privateKeyToAddress } from "viem/accounts";
import type { UpstreamEvent } from "./events.js";
import { createOracleSigner, eventDigest, eventTypedData, type SigningDomain } from "./signer.js";

const ORACLE_KEY: Hex = "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a"; // Anvil test key #2
const domain: SigningDomain = { chainId: 31337, verifyingContract: "0x5FbDB2315678afecb367f032d93F642f64180aa3" };

const event: UpstreamEvent = {
  eventId: `0x${"11".repeat(32)}`,
  kind: 0,
  repoId: 1001n,
  commitSha: `0x${"ab".repeat(20)}${"00".repeat(12)}`,
  severity: 3,
  issuedAt: 1_700_000_000n,
  deadline: 1_700_000_600n,
};

describe("oracle signer", () => {
  it("signs typed data that recovers to the oracle address", async () => {
    const signer = createOracleSigner(ORACLE_KEY, domain);
    const signature = await signer.sign(event);

    const recovered = await recoverTypedDataAddress({ ...eventTypedData(event, domain), signature });
    assert.equal(recovered, privateKeyToAddress(ORACLE_KEY));
    assert.equal(recovered, signer.address);
  });

  it("does not recover the oracle if any field is tampered with", async () => {
    const signature = await createOracleSigner(ORACLE_KEY, domain).sign(event);
    const tampered = { ...event, severity: 0 as const };
    const recovered = await recoverTypedDataAddress({ ...eventTypedData(tampered, domain), signature });
    assert.notEqual(recovered, privateKeyToAddress(ORACLE_KEY));
  });

  it("binds the signature to one chain and one adapter", async () => {
    const signature = await createOracleSigner(ORACLE_KEY, domain).sign(event);
    for (const other of [
      { ...domain, chainId: 1 },
      { ...domain, verifyingContract: "0x0000000000000000000000000000000000000001" as const },
    ]) {
      const recovered = await recoverTypedDataAddress({ ...eventTypedData(event, other), signature });
      assert.notEqual(recovered, privateKeyToAddress(ORACLE_KEY));
    }
  });

  it("matches the digest the Solidity adapter computes", () => {
    // The same constant is asserted in contracts/test/EventAdapter.t.sol
    // (test_DigestMatchesRelayerFixture). If either side changes its typed data, one fails.
    assert.equal(eventDigest(event, domain), "0xddddebcca5501842c69eda9b13a7df92a579cca6c3135f2ddbb08ddd81271056");
  });
});
