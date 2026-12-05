// @ts-check
// Builds the environment for local development.
//
// Values from .env win. Any key left blank is filled from Anvil's public default mnemonic, so
// `npm run dev` works on a fresh clone without committing or hand-copying any key. These
// accounts are well known: this is for a local chain only.
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { mnemonicToAccount, privateKeyToAccount } from "viem/accounts";
import { bytesToHex } from "viem";

/** The repository root. */
export const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const ANVIL_MNEMONIC = "test test test test test test test test test test test junk";

/** Settings a fresh clone runs with when .env leaves them blank. */
const DEFAULTS = Object.freeze({
  RPC_URL: "http://127.0.0.1:8545",
  CHAIN_ID: "31337",
  RELAYER_PORT: "8787",
  DEMO_MODE: "true",
  GITHUB_WEBHOOK_SECRET: "kascade-local-dev-secret",
});

/** Which Anvil account plays which role. */
export const ROLES = [
  { env: "DEPLOYER_PRIVATE_KEY", index: 0, label: "Deployer (admin)" },
  { env: "SUBMITTER_PRIVATE_KEY", index: 1, label: "Relayer gas payer" },
  { env: "ORACLE_PRIVATE_KEY", index: 2, label: "Oracle signer" },
  { env: "LIB_A_PRIVATE_KEY", index: 3, label: "lib-a maintainer" },
  { env: "PROJECT_B_PRIVATE_KEY", index: 4, label: "project-b maintainer" },
  { env: "PROJECT_C_PRIVATE_KEY", index: 5, label: "project-c maintainer" },
];

/** The personas the web app's dev wallet offers, in menu order. */
const DEMO_PERSONAS = [
  { index: 3, label: "lib-a maintainer", project: "acme/lib-a" },
  { index: 4, label: "project-b maintainer", project: "acme/project-b" },
  { index: 5, label: "project-c maintainer", project: "acme/project-c" },
  { index: 6, label: "Contributor" },
  { index: 7, label: "Stranger" },
  { index: 0, label: "Deployer (admin)" },
];

/**
 * @typedef {NodeJS.ProcessEnv & Record<keyof typeof DEFAULTS | "ORACLE_ADDRESS", string>} DevEnv
 * The process environment with every setting the local stack needs filled in.
 */

/**
 * The Anvil account at `index` of the public test mnemonic.
 * @param {number} index
 */
export const anvilAccount = (index) => mnemonicToAccount(ANVIL_MNEMONIC, { addressIndex: index });

/**
 * The private key of an Anvil test account, as hex.
 * @param {number} index
 * @returns {import("viem").Hex}
 */
function anvilPrivateKey(index) {
  const key = anvilAccount(index).getHdKey().privateKey;
  if (!key) throw new Error(`Anvil account ${index} has no private key`);
  return bytesToHex(key);
}

/**
 * Reads .env and fills every blank setting with a local default.
 * @returns {DevEnv}
 */
export function loadDevEnv() {
  const envFile = join(root, ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);

  const env = { ...process.env };
  for (const [name, value] of Object.entries(DEFAULTS)) env[name] ||= value;
  for (const { env: name, index } of ROLES) env[name] ||= anvilPrivateKey(index);
  env.ORACLE_ADDRESS = privateKeyToAccount(/** @type {import("viem").Hex} */ (env.ORACLE_PRIVATE_KEY)).address;
  return /** @type {DevEnv} */ (env);
}

/** Public addresses of the demo personas, for the web app's dev wallet. */
export function demoAccounts() {
  return DEMO_PERSONAS.map(({ index, ...rest }) => ({ ...rest, address: anvilAccount(index).address }));
}
