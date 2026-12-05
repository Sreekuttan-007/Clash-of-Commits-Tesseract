import { describe, expect, it } from "vitest";
import type { Deployment } from "@/lib/deployment";
import { createAppConfig } from "./wagmi";

const base = {
  chainId: 31337,
  rpcUrl: "http://127.0.0.1:8545",
  accounts: [{ label: "lib-a maintainer", address: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266" }],
} as unknown as Deployment;

describe("createAppConfig", () => {
  it("offers the demo wallet first on a local demo, next to real wallets", () => {
    const config = createAppConfig({ ...base, demoMode: true });
    const ids = config.connectors.map((c) => c.id);
    expect(ids[0]).toBe("kascade-dev");
    expect(ids.length).toBeGreaterThan(1);
    expect(config.chains[0]).toMatchObject({ id: 31337, name: "Anvil (local)" });
  });

  it("never offers the demo wallet outside demo mode", () => {
    const config = createAppConfig({ ...base, chainId: 11155111, demoMode: false, explorerUrl: "https://x.test" });
    expect(config.connectors.map((c) => c.id)).not.toContain("kascade-dev");
    expect(config.chains[0]).toMatchObject({ name: "Chain 11155111" });
    expect(config.chains[0]?.blockExplorers?.default.url).toBe("https://x.test");
  });
});
