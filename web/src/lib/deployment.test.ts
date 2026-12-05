import { afterEach, describe, expect, it, vi } from "vitest";
import { loadDeployment } from "./deployment";

const A = "0x5FbDB2315678afecb367f032d93F642f64180aa3";
const valid = {
  chainId: 31337,
  deployBlock: 0,
  rpcUrl: "http://127.0.0.1:8545",
  relayerUrl: "http://localhost:8787",
  demoMode: true,
  accounts: [],
  registry: A,
  vault: A,
  trampoline: A,
  adapter: A,
  engine: A,
  releaseSeverityCondition: A,
  maintainerApprovalCondition: A,
  blastRadius: A,
};
const serve = (status: number, body: unknown) =>
  vi.stubGlobal(
    "fetch",
    vi.fn(() => Promise.resolve(new Response(JSON.stringify(body), { status }))),
  );

afterEach(() => vi.unstubAllGlobals());

describe("loadDeployment", () => {
  it("returns the validated deployment", async () => {
    serve(200, valid);
    await expect(loadDeployment()).resolves.toMatchObject({ chainId: 31337, engine: A });
  });

  it("explains a missing deployment", async () => {
    serve(404, {});
    await expect(loadDeployment()).rejects.toThrow(/Run `npm run dev`/);
  });

  it("names the field when the file is stale or broken", async () => {
    serve(200, { ...valid, vault: "0xnope" });
    await expect(loadDeployment()).rejects.toThrow(/deployment\.json is invalid \(vault\)/);
  });
});
