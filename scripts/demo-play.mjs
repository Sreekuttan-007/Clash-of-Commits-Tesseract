// Plays the rest of the demo cascade with a pause between steps, so it can be watched in the UI.
//   npm run dev                                  (wait for "relayer listening")
//   click "Publish critical release of lib-a"    (or run: curl -X POST localhost:8787/dev/simulate ...)
//   npm run demo:play                            (optional: STEP_MS=8000 to slow it down)
//
// It acts as the contributor and the maintainers: submit the fix for #0, approve it, then do the
// same for #1, and finally withdraw. Every transaction is real; the contracts decide the outcome.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createPublicClient, createWalletClient, http, keccak256, toBytes } from "viem";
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

const [B, C, CONTRIBUTOR] = [4, 5, 6];
const Status = { Open: 1, Triggered: 2, Submitted: 3, Executed: 5 };
const pauseMs = Number(env.STEP_MS ?? 6_000);

const contracts = {
  engine: { address: deployment.engine, abi: abi("CommitmentEngine") },
  vault: { address: deployment.vault, abi: abi("EscrowVault") },
  approval: { address: deployment.maintainerApprovalCondition, abi: abi("MaintainerApprovalCondition") },
};

async function send(index, contract, functionName, args = []) {
  const hash = await wallet(index).writeContract({ ...contracts[contract], functionName, args });
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new Error(`${functionName} reverted`);
}
const statusOf = async (id) =>
  (await publicClient.readContract({ ...contracts.engine, functionName: "getCommitment", args: [id] })).status;
const pause = () => new Promise((resolve) => setTimeout(resolve, pauseMs));

async function step(text, action) {
  console.log(`- ${text}`);
  await action();
  await pause();
}

if ((await statusOf(0n)) !== Status.Triggered) {
  console.error("Commitment #0 is not Triggered. Publish the critical release first, on a freshly seeded chain.");
  process.exit(1);
}

const pr = (repo, number) => keccak256(toBytes(`https://github.com/acme/${repo}/pull/${number}`));

await step("contributor submits the migration PR for #0 (project-b)", () =>
  send(CONTRIBUTOR, "engine", "submitFix", [0n, pr("project-b", 7)]),
);
await step("project-b's maintainer approves: #0 pays, #2 pays, #1 opens", () => send(B, "approval", "approve", [0n]));
await step("contributor submits the migration PR for #1 (project-c)", () =>
  send(CONTRIBUTOR, "engine", "submitFix", [1n, pr("project-c", 9)]),
);
await step("project-c's maintainer approves: #1 pays, #3 pays", () => send(C, "approval", "approve", [1n]));
await step("contributor withdraws the bounties", () => send(CONTRIBUTOR, "vault", "withdraw"));

const done = await Promise.all([0n, 1n, 2n, 3n].map(statusOf));
console.log(
  done.every((s) => s === Status.Executed)
    ? "Cascade complete: #0 to #3 paid out."
    : `Finished, statuses: ${done.join(",")}`,
);
