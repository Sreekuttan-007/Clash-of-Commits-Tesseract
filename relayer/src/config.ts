import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { getAddress, isAddress, type Address, type Hex } from "viem";
import { privateKeyToAddress } from "viem/accounts";

/** The relayer's settings, read once from the environment and validated. */
export interface RelayerConfig {
  rpcUrl: string;
  chainId: number;
  port: number;
  /** Current secret first, then the previous one while a rotation is in progress. */
  webhookSecrets: string[];
  /** Signs events. Needs `ORACLE_SIGNER_ROLE` on the adapter; holds no gas money. */
  oracleKey: Hex;
  /** Pays gas for submissions. Has no role on-chain, so it cannot forge events. */
  submitterKey: Hex;
  adapter: Address;
  dbPath: string;
  demoMode: boolean;
  githubToken: string | undefined;
  corsOrigin: string;
  /** Optional: turns on the graph's AI helper (POST /explain). */
  groqApiKey: string | undefined;
  groqModel: string | undefined;
  eventTtlSeconds: number;
}

const MIN_SECRET_LENGTH = 16;

/** An optional setting: unset and empty (`NAME=` in .env) both mean "not configured". */
function optional(env: NodeJS.ProcessEnv, name: string): string | undefined {
  const value = env[name]?.trim();
  return value === "" ? undefined : value;
}

function required(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name];
  if (!value) throw new Error(`Missing environment variable ${name}. Copy .env.example to .env.`);
  return value;
}

function privateKey(env: NodeJS.ProcessEnv, name: string): Hex {
  const value = required(env, name);
  if (!/^0x[0-9a-fA-F]{64}$/.test(value)) throw new Error(`${name} must be a 0x-prefixed 32-byte hex string`);
  return value as Hex;
}

function integer(env: NodeJS.ProcessEnv, name: string, fallback: number): number {
  const value = env[name];
  if (value === undefined || value === "") return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) throw new Error(`${name} must be a positive integer`);
  return parsed;
}

function adapterAddress(env: NodeJS.ProcessEnv, chainId: number, deploymentsDir: string): Address {
  const override = env.ADAPTER_ADDRESS;
  if (override) {
    if (!isAddress(override)) throw new Error("ADAPTER_ADDRESS is not a valid address");
    return getAddress(override);
  }
  const file = join(deploymentsDir, `${chainId}.json`);
  if (!existsSync(file)) throw new Error(`No deployment for chain ${chainId} at ${file}. Run: npm run deploy`);
  const { adapter } = JSON.parse(readFileSync(file, "utf8")) as { adapter?: string };
  if (!adapter || !isAddress(adapter)) throw new Error(`${file} has no valid "adapter" address`);
  return getAddress(adapter);
}

/** Reads and validates configuration. Throws a readable error instead of starting half-configured. */
export function loadConfig(env: NodeJS.ProcessEnv, deploymentsDir: string): RelayerConfig {
  const chainId = integer(env, "CHAIN_ID", 31337);

  const webhookSecrets = [required(env, "GITHUB_WEBHOOK_SECRET"), env.GITHUB_WEBHOOK_SECRET_PREVIOUS ?? ""].filter(
    (secret) => secret.length > 0,
  );
  for (const secret of webhookSecrets) {
    if (secret.length < MIN_SECRET_LENGTH) {
      throw new Error(`Webhook secrets must be at least ${MIN_SECRET_LENGTH} characters`);
    }
  }

  const oracleKey = privateKey(env, "ORACLE_PRIVATE_KEY");
  const submitterKey = privateKey(env, "SUBMITTER_PRIVATE_KEY");
  if (privateKeyToAddress(oracleKey) === privateKeyToAddress(submitterKey)) {
    throw new Error(
      "ORACLE_PRIVATE_KEY and SUBMITTER_PRIVATE_KEY must differ: the key that pays gas must not sign events",
    );
  }

  return {
    rpcUrl: env.RPC_URL ?? "http://127.0.0.1:8545",
    chainId,
    port: integer(env, "RELAYER_PORT", 8787),
    webhookSecrets,
    oracleKey,
    submitterKey,
    adapter: adapterAddress(env, chainId, deploymentsDir),
    dbPath: env.RELAYER_DB_PATH ?? "relayer.sqlite",
    demoMode: env.DEMO_MODE === "true",
    githubToken: optional(env, "GITHUB_TOKEN"),
    corsOrigin: env.WEB_ORIGIN ?? "http://localhost:5173",
    groqApiKey: optional(env, "GROQ_API_KEY"),
    groqModel: optional(env, "GROQ_MODEL"),
    eventTtlSeconds: integer(env, "EVENT_TTL_SECONDS", 600),
  };
}
