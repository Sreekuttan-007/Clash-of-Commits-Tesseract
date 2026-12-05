import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createPublicClient, http } from "viem";
import { createViemSubmitter } from "./chain.js";
import { loadConfig } from "./config.js";
import { createChainReset } from "./demoReset.js";
import { createExplainer } from "./explain.js";
import { eventAdapterAbi } from "./generated/abis.js";
import { DemoTagResolver, GitHubTagResolver } from "./githubApi.js";
import { jsonLogger as log } from "./logger.js";
import { createRelayerServer } from "./server.js";
import { createOracleSigner } from "./signer.js";
import { DeliveryStore } from "./store.js";
import { Worker } from "./worker.js";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const envFile = join(repoRoot, ".env");
if (existsSync(envFile)) process.loadEnvFile(envFile);

const config = loadConfig(process.env, join(repoRoot, "deployments"));
const signer = createOracleSigner(config.oracleKey, { chainId: config.chainId, verifyingContract: config.adapter });

/** Warns early if the signing key would be rejected by the contract. */
async function checkOracleRole(): Promise<void> {
  const client = createPublicClient({ transport: http(config.rpcUrl) });
  try {
    const role = await client.readContract({
      address: config.adapter,
      abi: eventAdapterAbi,
      functionName: "ORACLE_SIGNER_ROLE",
    });
    const authorised = await client.readContract({
      address: config.adapter,
      abi: eventAdapterAbi,
      functionName: "hasRole",
      args: [role, signer.address],
    });
    if (!authorised)
      log.warn("oracle key lacks ORACLE_SIGNER_ROLE; events will be rejected", { oracle: signer.address });
  } catch (error) {
    log.warn("could not check the oracle role", { error: error instanceof Error ? error.message : String(error) });
  }
}

const store = new DeliveryStore(config.dbPath);
const worker = new Worker({
  store,
  signer,
  log,
  submitter: createViemSubmitter({
    rpcUrl: config.rpcUrl,
    chainId: config.chainId,
    adapter: config.adapter,
    submitterKey: config.submitterKey,
  }),
  // The simulated demo repositories do not exist on GitHub, so demo mode fakes the tag lookup.
  resolver: config.demoMode ? new DemoTagResolver() : new GitHubTagResolver(config.githubToken),
  eventTtlSeconds: config.eventTtlSeconds,
});

// Demo mode: snapshot the freshly seeded chain now, so the demo can be reset to it later.
const chainReset = config.demoMode ? createChainReset(config.rpcUrl) : Promise.resolve(undefined);
const resetDemo = async (): Promise<void> => {
  const chain = await chainReset;
  if (!chain) throw new Error("the chain cannot be reset");
  await chain.reset();
};

const server = createRelayerServer({
  store,
  log,
  secrets: config.webhookSecrets,
  corsOrigin: config.corsOrigin,
  onAccepted: () => worker.wake(),
  explain: config.groqApiKey ? createExplainer({ apiKey: config.groqApiKey, model: config.groqModel }) : undefined,
  demo: config.demoMode ? { baseUrl: `http://127.0.0.1:${config.port}`, reset: resetDemo } : undefined,
});

server.listen(config.port, () => {
  log.info("relayer listening", {
    port: config.port,
    chainId: config.chainId,
    adapter: config.adapter,
    oracle: signer.address,
    demoMode: config.demoMode,
  });
  worker.start();
  void checkOracleRole();
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    worker.stop();
    server.close(() => {
      store.close();
      process.exit(0);
    });
  });
}
