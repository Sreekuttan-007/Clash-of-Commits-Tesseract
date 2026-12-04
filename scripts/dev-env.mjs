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

export const root = join(dirname(fileURLToPath(import.meta.url)), "..");

const ANVIL_MNEMONIC = "test test test test test test test test test test test junk";

/** Which Anvil account plays which role. */
export const ROLES = [
  { env: "DEPLOYER_PRIVATE_KEY", index: 0, label: "Deployer (admin)" },
  { env: "SUBMITTER_PRIVATE_KEY", index: 1, label: "Relayer gas payer" },
  { env: "ORACLE_PRIVATE_KEY", index: 2, label: "Oracle signer" },
  { env: "LIB_A_PRIVATE_KEY", index: 3, label: "lib-a maintainer" },
  { env: "PROJECT_B_PRIVATE_KEY", index: 4, label: "project-b maintainer" },
  { env: "PROJECT_C_PRIVATE_KEY", index: 5, label: "project-c maintainer" },
];

/** Two extra personas for the demo: a contributor who fixes things and an outsider. */
export const EXTRA_PERSONAS = [
  { index: 6, label: "Contributor" },
  { index: 7, label: "Stranger" },
];

export const anvilAccount = (index) => mnemonicToAccount(ANVIL_MNEMONIC, { addressIndex: index });

export function loadDevEnv() {
  const envFile = join(root, ".env");
  if (existsSync(envFile)) process.loadEnvFile(envFile);

  const env = { ...process.env };
  env.RPC_URL ||= "http://127.0.0.1:8545";
  env.CHAIN_ID ||= "31337";
  env.RELAYER_PORT ||= "8787";
  env.DEMO_MODE ||= "true";
  env.GITHUB_WEBHOOK_SECRET ||= "kascade-local-dev-secret";

  for (const { env: name, index } of ROLES) {
    env[name] ||= bytesToHex(anvilAccount(index).getHdKey().privateKey);
  }
  env.ORACLE_ADDRESS = privateKeyToAccount(env.ORACLE_PRIVATE_KEY).address;
  return env;
}

/** Public addresses of the demo personas, for the web app's dev wallet. */
export function demoAccounts() {
  const personas = [
    { index: 3, label: "lib-a maintainer", project: "acme/lib-a" },
    { index: 4, label: "project-b maintainer", project: "acme/project-b" },
    { index: 5, label: "project-c maintainer", project: "acme/project-c" },
    { index: 6, label: "Contributor" },
    { index: 7, label: "Stranger" },
    { index: 0, label: "Deployer (admin)" },
  ];
  return personas.map(({ index, ...rest }) => ({ ...rest, address: anvilAccount(index).address }));
}
