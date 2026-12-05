// @ts-check
// End-to-end check of the problem statement's scenario against a running stack:
//   npm run dev      (in one terminal, wait for "relayer listening")
//   npm run test:e2e (in another)
//
// It plays all eight steps with real transactions and a real HMAC-signed webhook, and asserts
// what the contracts did at each one. It expects a freshly seeded chain.
import assert from "node:assert/strict";
import { formatEther, keccak256, parseEther, toBytes } from "viem";
import { anvilAccount, loadDevEnv } from "./dev-env.mjs";
import { Persona, Status, connectDemo, waitFor } from "./lib/chain.mjs";

const env = loadDevEnv();
const { publicClient, read, send, statusOf } = connectDemo(env);
const { LIB_A, PROJECT_B, PROJECT_C, CONTRIBUTOR } = Persona;

const libA = keccak256(toBytes("acme/lib-a"));
const projectB = keccak256(toBytes("acme/project-b"));
const projectC = keccak256(toBytes("acme/project-c"));
const contributor = anvilAccount(CONTRIBUTOR).address;
const libAMaintainer = anvilAccount(LIB_A).address;

/** @param {bigint} wei */
const eth = (wei) => `${formatEther(wei)} ETH`;
/** @param {string} url */
const prRef = (url) => keccak256(toBytes(url));

let step = 0;
/** @param {string} text */
const announce = (text) => console.log(`\n${++step}. ${text}`);
/** @param {string} text */
const note = (text) => console.log(`   ${text}`);

/** Step 1: the seeded ecosystem graph, with every commitment armed. */
async function ecosystemIsSeeded() {
  announce("Ecosystem graph: lib-a with two dependents");
  assert.ok(await read("registry", "dependsOn", [projectB, libA]));
  assert.ok(await read("registry", "dependsOn", [projectC, libA]));
  assert.equal(await read("engine", "commitmentCount"), 5n);
  for (const id of [0n, 1n, 2n, 3n, 4n]) {
    assert.equal(await statusOf(id), Status.Open, "run against a freshly seeded chain");
  }
  note("lib-a <- project-b, lib-a <- project-c; five commitments armed");
}

/** Step 2: project-b's commitment holds escrow, and Blast Radius previews the cascade. */
async function commitmentHoldsEscrow() {
  announce("Project B's WHEN/IF/THEN commitment holds escrow in the vault");
  const bounty = await read("engine", "getCommitment", [0n]);
  assert.equal(bounty.funder.toLowerCase(), anvilAccount(PROJECT_B).address.toLowerCase());
  assert.equal(await read("vault", "escrowOf", [0n]), parseEther("1"));
  note("#0: when lib-a ships a release >= Major, open a 1 ETH migration bounty");

  const [steps, totalWei] = await read("blast", "preview", [libA, 0, 3]);
  note(`Blast Radius preview: ${steps.length} steps, ${eth(totalWei)} would move`);
  assert.equal(totalWei, parseEther("1.65"));
}

/** Steps 3 and 4: a signed release webhook reaches the adapter, which triggers project-b's bounty. */
async function releaseTriggersBounty() {
  announce("A critical release of lib-a occurs (real HMAC-signed webhook -> relayer -> adapter)");
  const response = await fetch(`http://localhost:${env.RELAYER_PORT}/dev/simulate`, {
    method: "POST",
    body: JSON.stringify({ kind: "release", repo: "acme/lib-a" }),
  });
  assert.equal(response.status, 200, "relayer must run with DEMO_MODE=true");

  announce("The event adapter verifies the signed event and notifies Project B");
  await waitFor("commitment #0 to trigger", async () => (await statusOf(0n)) === Status.Triggered);
  note("#0 is now Triggered: the bounty is open for claims");
  assert.equal(await statusOf(1n), Status.Open, "dependents wait for the first payout");
}

/** Steps 5 and 6: a contributor submits the fix; only project-b's maintainer may approve it. */
async function fixIsSubmittedAndApproved() {
  announce("A contributor submits the migration PR");
  await send(CONTRIBUTOR, "engine", "submitFix", [0n, prRef("https://github.com/acme/project-b/pull/42")]);
  assert.equal(await statusOf(0n), Status.Submitted);

  announce("An unauthorised account cannot approve; Project B's maintainer can");
  await assert.rejects(send(LIB_A, "approval", "approve", [0n]), "the lib-a maintainer must not approve B's bounty");
  await send(PROJECT_B, "approval", "approve", [0n]);
}

/** Step 7: the escrow is released as a pull payment the contributor withdraws. */
async function escrowIsReleased() {
  announce("The contract releases escrow (pull payment)");
  assert.equal(await statusOf(0n), Status.Executed);
  assert.equal(await read("vault", "pendingOf", [contributor]), parseEther("1"));
  const before = await publicClient.getBalance({ address: contributor });
  await send(CONTRIBUTOR, "vault", "withdraw");
  assert.ok((await publicClient.getBalance({ address: contributor })) > before + parseEther("0.99"));
  note("contributor withdrew 1 ETH");
}

/** Step 8: the downstream commitments reacted in the same transaction, and the chain runs to the end. */
async function downstreamReacts() {
  announce("A second downstream commitment reacts to the first execution, in the same transaction");
  assert.equal(await statusOf(1n), Status.Triggered, "C's migration bounty opened");
  assert.equal(await statusOf(2n), Status.Executed, "B's grant to lib-a paid");
  assert.equal(await read("vault", "pendingOf", [libAMaintainer]), parseEther("0.1"));
  note("#1 Triggered (0.5 ETH bounty for project-c), #2 Executed (0.1 ETH grant to lib-a)");

  await send(CONTRIBUTOR, "engine", "submitFix", [1n, prRef("https://github.com/acme/project-c/pull/9")]);
  await send(PROJECT_C, "approval", "approve", [1n]);
  assert.equal(await statusOf(3n), Status.Executed);
  assert.equal(await read("vault", "pendingOf", [libAMaintainer]), parseEther("0.15"));
  note("#3 Executed: the domino chain ran to the end");
}

await ecosystemIsSeeded();
await commitmentHoldsEscrow();
await releaseTriggersBounty();
await fixIsSubmittedAndApproved();
await escrowIsReleased();
await downstreamReacts();
console.log("\nAll eight steps passed.");
