// End-to-end check of the problem statement's scenario against a running stack:
//   npm run dev      (in one terminal, wait for "relayer listening")
//   npm run test:e2e (in another)
//
// It plays all eight steps with real transactions and a real HMAC-signed webhook, and asserts
// what the contracts did at each one. It expects a freshly seeded chain.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createPublicClient, createWalletClient, formatEther, http, keccak256, parseEther, toBytes } from "viem";
import { anvilAccount, loadDevEnv, root } from "./dev-env.mjs";

const env = loadDevEnv();
const deployment = JSON.parse(readFileSync(join(root, "deployments", `${env.CHAIN_ID}.json`), "utf8"));
const abi = (name) => JSON.parse(readFileSync(join(root, "contracts/out", `${name}.sol`, `${name}.json`), "utf8")).abi;

const chain = {
  id: Number(env.CHAIN_ID),
  name: "local",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: [env.RPC_URL] } },
};
const publicClient = createPublicClient({ chain, transport: http() });
const wallet = (index) => createWalletClient({ account: anvilAccount(index), chain, transport: http() });

const [LIB_A, B, C, CONTRIBUTOR] = [3, 4, 5, 6];
const Status = {
  PendingApproval: 0,
  Open: 1,
  Triggered: 2,
  Submitted: 3,
  Paused: 4,
  Executed: 5,
  Refunded: 6,
  Drained: 7,
};

const contracts = {
  engine: { address: deployment.engine, abi: abi("CommitmentEngine") },
  vault: { address: deployment.vault, abi: abi("EscrowVault") },
  approval: { address: deployment.maintainerApprovalCondition, abi: abi("MaintainerApprovalCondition") },
  blast: { address: deployment.blastRadius, abi: abi("BlastRadius") },
  registry: { address: deployment.registry, abi: abi("ProjectRegistry") },
};

const read = (contract, functionName, args = []) =>
  publicClient.readContract({ ...contracts[contract], functionName, args });
async function send(index, contract, functionName, args = []) {
  const hash = await wallet(index).writeContract({ ...contracts[contract], functionName, args });
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  assert.equal(receipt.status, "success", `${functionName} reverted`);
}
const statusOf = async (id) => (await read("engine", "getCommitment", [id])).status;
const eth = (wei) => `${formatEther(wei)} ETH`;

async function waitFor(description, predicate, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`Timed out waiting for ${description}`);
}

let step = 0;
const announce = (text) => console.log(`\n${++step}. ${text}`);

// ---- Step 1: the ecosystem graph ------------------------------------------------------------
announce("Ecosystem graph: lib-a with two dependents");
const libA = keccak256(toBytes("acme/lib-a"));
const projectB = keccak256(toBytes("acme/project-b"));
const projectC = keccak256(toBytes("acme/project-c"));
assert.ok(await read("registry", "dependsOn", [projectB, libA]));
assert.ok(await read("registry", "dependsOn", [projectC, libA]));
assert.equal(await read("engine", "commitmentCount"), 5n);
for (const id of [0n, 1n, 2n, 3n, 4n])
  assert.equal(await statusOf(id), Status.Open, "run against a freshly seeded chain");
console.log("   lib-a <- project-b, lib-a <- project-c; five commitments armed");

// ---- Step 2: B's commitment and escrow --------------------------------------------------------
announce("Project B's WHEN/IF/THEN commitment holds escrow in the vault");
const bounty = await read("engine", "getCommitment", [0n]);
assert.equal(bounty.funder.toLowerCase(), anvilAccount(B).address.toLowerCase());
assert.equal(await read("vault", "escrowOf", [0n]), parseEther("1"));
console.log("   #0: when lib-a ships a release >= Major, open a 1 ETH migration bounty");

// Blast Radius: what would happen, before anyone triggers it.
const [steps, totalWei] = await read("blast", "preview", [libA, 0, 3]);
console.log(`   Blast Radius preview: ${steps.length} steps, ${eth(totalWei)} would move`);
assert.equal(totalWei, parseEther("1.65"));

// ---- Steps 3 + 4: critical release, adapter notifies B ------------------------------------------
announce("A critical release of lib-a occurs (real HMAC-signed webhook -> relayer -> adapter)");
const response = await fetch(`http://localhost:${env.RELAYER_PORT}/dev/simulate`, {
  method: "POST",
  body: JSON.stringify({ kind: "release", repo: "acme/lib-a" }),
});
assert.equal(response.status, 200, "relayer must run with DEMO_MODE=true");
announce("The event adapter verifies the signed event and notifies Project B");
await waitFor("commitment #0 to trigger", async () => (await statusOf(0n)) === Status.Triggered);
console.log("   #0 is now Triggered: the bounty is open for claims");
assert.equal(await statusOf(1n), Status.Open, "dependents wait for the first payout");

// ---- Step 5: contributor submits the migration PR -----------------------------------------------
announce("A contributor submits the migration PR");
await send(CONTRIBUTOR, "engine", "submitFix", [0n, keccak256(toBytes("https://github.com/acme/project-b/pull/42"))]);
assert.equal(await statusOf(0n), Status.Submitted);

// ---- Step 6: authorised maintainer approves -----------------------------------------------------
announce("An unauthorised account cannot approve; Project B's maintainer can");
await assert.rejects(send(LIB_A, "approval", "approve", [0n]), "the lib-a maintainer must not approve B's bounty");
await send(B, "approval", "approve", [0n]);

// ---- Step 7: escrow released ---------------------------------------------------------------------
announce("The contract releases escrow (pull payment)");
assert.equal(await statusOf(0n), Status.Executed);
const contributor = anvilAccount(CONTRIBUTOR).address;
assert.equal(await read("vault", "pendingOf", [contributor]), parseEther("1"));
const before = await publicClient.getBalance({ address: contributor });
await send(CONTRIBUTOR, "vault", "withdraw");
assert.ok((await publicClient.getBalance({ address: contributor })) > before + parseEther("0.99"));
console.log("   contributor withdrew 1 ETH");

// ---- Step 8: the second downstream commitment reacts ---------------------------------------------
announce("A second downstream commitment reacts to the first execution, in the same transaction");
assert.equal(await statusOf(1n), Status.Triggered, "C's migration bounty opened");
assert.equal(await statusOf(2n), Status.Executed, "B's grant to lib-a paid");
assert.equal(await read("vault", "pendingOf", [anvilAccount(LIB_A).address]), parseEther("0.1"));
console.log("   #1 Triggered (0.5 ETH bounty for project-c), #2 Executed (0.1 ETH grant to lib-a)");

// Bonus: finish the chain.
await send(CONTRIBUTOR, "engine", "submitFix", [1n, keccak256(toBytes("https://github.com/acme/project-c/pull/9"))]);
await send(C, "approval", "approve", [1n]);
assert.equal(await statusOf(3n), Status.Executed);
assert.equal(await read("vault", "pendingOf", [anvilAccount(LIB_A).address]), parseEther("0.15"));
console.log("   #3 Executed: the domino chain ran to the end");

console.log("\nAll eight steps passed.");
