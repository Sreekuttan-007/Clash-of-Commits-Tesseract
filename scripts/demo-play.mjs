// @ts-check
// Plays the rest of the demo cascade with a pause between steps, so it can be watched in the UI.
//   npm run dev                                  (wait for "relayer listening")
//   click "Publish critical release of lib-a"    (or run: curl -X POST localhost:8787/dev/simulate ...)
//   npm run demo:play                            (optional: STEP_MS=8000 to slow it down)
//
// It acts as the contributor and the maintainers: submit the fix for #0, approve it, then do the
// same for #1, and finally withdraw. Every transaction is real; the contracts decide the outcome.
import { keccak256, toBytes } from "viem";
import { loadDevEnv } from "./dev-env.mjs";
import { Persona, Status, connectDemo, sleep } from "./lib/chain.mjs";

/** Default pause between steps, long enough to watch each cascade animation finish. */
const DEFAULT_STEP_MS = 6_000;

const env = loadDevEnv();
const { send, statusOf } = connectDemo(env);
const { PROJECT_B, PROJECT_C, CONTRIBUTOR } = Persona;
const pauseMs = Number(env.STEP_MS ?? DEFAULT_STEP_MS);

/**
 * The pull request reference the engine stores: keccak256 of its URL.
 * @param {string} repo
 * @param {number} number
 */
const pr = (repo, number) => keccak256(toBytes(`https://github.com/acme/${repo}/pull/${number}`));

/**
 * Runs one narrated step, then pauses so the UI can catch up.
 * @param {string} text
 * @param {() => Promise<void>} action
 */
async function step(text, action) {
  console.log(`- ${text}`);
  await action();
  await sleep(pauseMs);
}

if ((await statusOf(0n)) !== Status.Triggered) {
  console.error("Commitment #0 is not Triggered. Publish the critical release first, on a freshly seeded chain.");
  process.exit(1);
}

await step("contributor submits the migration PR for #0 (project-b)", () =>
  send(CONTRIBUTOR, "engine", "submitFix", [0n, pr("project-b", 7)]),
);
await step("project-b's maintainer approves: #0 pays, #2 pays, #1 opens", () =>
  send(PROJECT_B, "approval", "approve", [0n]),
);
await step("contributor submits the migration PR for #1 (project-c)", () =>
  send(CONTRIBUTOR, "engine", "submitFix", [1n, pr("project-c", 9)]),
);
await step("project-c's maintainer approves: #1 pays, #3 pays", () => send(PROJECT_C, "approval", "approve", [1n]));
await step("contributor withdraws the bounties", () => send(CONTRIBUTOR, "vault", "withdraw"));

const done = await Promise.all([0n, 1n, 2n, 3n].map(statusOf));
console.log(
  done.every((s) => s === Status.Executed)
    ? "Cascade complete: #0 to #3 paid out."
    : `Finished, statuses: ${done.join(",")}`,
);
