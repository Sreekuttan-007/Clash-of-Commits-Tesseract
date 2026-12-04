import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { getAddress, type Address, type Hex } from "viem";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

const envFile = join(repoRoot, ".env");
if (existsSync(envFile)) process.loadEnvFile(envFile);

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable ${name}. Copy .env.example to .env.`);
  return value;
}

function privateKey(name: string): Hex {
  const value = required(name);
  if (!/^0x[0-9a-fA-F]{64}$/.test(value)) throw new Error(`${name} must be a 0x-prefixed 32-byte hex key`);
  return value as Hex;
}

export interface Deployment {
  chainId: number;
  registry: Address;
  engine: Address;
  adapter: Address;
}

function loadDeployment(chainId: number): Deployment {
  const file = join(repoRoot, "deployments", `${chainId}.json`);
  if (!existsSync(file)) throw new Error(`No deployment for chain ${chainId}. Run: npm run deploy`);
  const raw = JSON.parse(readFileSync(file, "utf8")) as Partial<Record<"registry" | "engine" | "adapter", string>>;
  const address = (key: "registry" | "engine" | "adapter"): Address => {
    const value = raw[key];
    if (!value) throw new Error(`Deployment file ${file} has no "${key}" address`);
    return getAddress(value);
  };
  return { chainId, registry: address("registry"), engine: address("engine"), adapter: address("adapter") };
}

const chainId = Number(process.env.CHAIN_ID ?? 31337);

export const config = {
  rpcUrl: process.env.RPC_URL ?? "http://127.0.0.1:8545",
  chainId,
  port: Number(process.env.RELAYER_PORT ?? 8787),
  webhookSecret: required("GITHUB_WEBHOOK_SECRET"),
  oraclePrivateKey: privateKey("ORACLE_PRIVATE_KEY"),
  relayerPrivateKey: privateKey("RELAYER_PRIVATE_KEY"),
  demoMode: process.env.DEMO_MODE === "true",
  allowedOrigin: process.env.FRONTEND_ORIGIN ?? "http://localhost:5173",
  deployment: loadDeployment(chainId),
} as const;
