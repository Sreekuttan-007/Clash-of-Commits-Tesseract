// @ts-check
// Brings up everything that sits on top of a running Anvil: deploys the contracts, seeds the
// demo ecosystem, publishes the deployment for the web app, then runs the relayer in the
// foreground. Started by `npm run dev` next to Anvil and the web app.
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { demoAccounts, loadDevEnv, root } from "./dev-env.mjs";

const env = loadDevEnv();
/** @param {string} message */
const log = (message) => console.log(`[stack] ${message}`);

/**
 * Sends one JSON-RPC request to the chain.
 * @param {string} url
 * @param {string} method
 * @param {unknown[]} params
 */
function rpcRequest(url, method, params) {
  return fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
}

/**
 * Polls the RPC endpoint until it answers.
 * @param {string} url
 * @param {number} [attempts]
 */
async function waitForChain(url, attempts = 60) {
  for (let i = 0; i < attempts; ++i) {
    try {
      const response = await rpcRequest(url, "eth_chainId", []);
      if (response.ok) return;
    } catch {
      // not up yet
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`No chain answering at ${url}. Is Anvil installed? https://getfoundry.sh`);
}

/**
 * Anvil gives every block a strictly increasing timestamp, so the burst of deploy and seed
 * transactions leaves chain time a few seconds ahead of the wall clock. Events are stamped with
 * real time and a commitment ignores events older than itself, so wait for the clock to catch up
 * before accepting webhooks. On a real chain this never arises.
 * @param {string} url
 */
async function waitForWallClock(url) {
  const response = await rpcRequest(url, "eth_getBlockByNumber", ["latest", false]);
  const { result } = /** @type {{ result: { timestamp: string } }} */ (await response.json());
  const chainTime = Number.parseInt(result.timestamp, 16);
  const wait = chainTime + 1 - Math.floor(Date.now() / 1000);
  if (wait > 0) {
    log(`chain time is ${wait}s ahead of the wall clock after seeding; waiting for it to catch up`);
    await new Promise((resolve) => setTimeout(resolve, wait * 1000));
  }
}

/**
 * Runs a Foundry script from contracts/script against the local chain.
 * @param {string} name
 */
function runScript(name) {
  log(`forge script ${name}`);
  const result = spawnSync("forge", ["script", `script/${name}`, "--rpc-url", env.RPC_URL, "--broadcast", "--slow"], {
    cwd: join(root, "contracts"),
    env,
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  if (result.status !== 0) throw new Error(`forge script ${name} failed`);
}

function publishDeployment() {
  const deployment = JSON.parse(readFileSync(join(root, "deployments", `${env.CHAIN_ID}.json`), "utf8"));
  const publicDir = join(root, "web", "public");
  mkdirSync(publicDir, { recursive: true });
  writeFileSync(
    join(publicDir, "deployment.json"),
    JSON.stringify(
      {
        ...deployment,
        rpcUrl: env.RPC_URL,
        relayerUrl: `http://localhost:${env.RELAYER_PORT}`,
        demoMode: env.DEMO_MODE === "true",
        accounts: demoAccounts(),
      },
      null,
      2,
    ),
  );
  log("wrote web/public/deployment.json");
}

await waitForChain(env.RPC_URL);
// Foundry only writes inside existing allowed paths, and a fresh clone has no deployments/ yet.
mkdirSync(join(root, "deployments"), { recursive: true });
runScript("Deploy.s.sol");
runScript("SeedDemo.s.sol");
publishDeployment();
await waitForWallClock(env.RPC_URL);

// Anvil starts empty every time, so deliveries remembered from a previous run mean nothing.
const dbPath = join(root, "relayer", "relayer.sqlite");
for (const suffix of ["", "-wal", "-shm"]) rmSync(dbPath + suffix, { force: true });
env.RELAYER_DB_PATH = dbPath;

log(`starting relayer on :${env.RELAYER_PORT}`);
const relayer = spawn("npm", ["start", "--prefix", "relayer"], {
  cwd: root,
  env,
  stdio: "inherit",
  shell: process.platform === "win32",
});
relayer.on("exit", (code) => process.exit(code ?? 0));
for (const signal of /** @type {const} */ (["SIGINT", "SIGTERM"])) process.on(signal, () => relayer.kill(signal));
