// Runs a Foundry script from contracts/ with variables from the root .env.
import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";

process.loadEnvFile(".env");
mkdirSync("deployments", { recursive: true });
const script = process.argv[2];
const result = spawnSync("forge", ["script", script, "--rpc-url", process.env.RPC_URL, "--broadcast"], {
  cwd: "contracts",
  stdio: "inherit",
});
process.exit(result.status ?? 1);
