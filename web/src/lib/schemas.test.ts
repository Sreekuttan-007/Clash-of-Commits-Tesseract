import { describe, expect, it } from "vitest";
import { DeliveriesResponseSchema, DeploymentSchema, ExplainResponseSchema } from "./schemas";

const A = "0x5FbDB2315678afecb367f032d93F642f64180aa3";
const deployment = {
  chainId: 31337,
  deployBlock: 0,
  rpcUrl: "http://127.0.0.1:8545",
  relayerUrl: "http://localhost:8787",
  demoMode: true,
  accounts: [{ label: "Contributor", address: A }],
  registry: A,
  vault: A,
  trampoline: A,
  adapter: A,
  engine: A,
  releaseSeverityCondition: A,
  maintainerApprovalCondition: A,
  blastRadius: A,
};

describe("DeploymentSchema", () => {
  it("accepts the file npm run dev writes", () => {
    expect(DeploymentSchema.parse(deployment).engine).toBe(A);
  });

  it("rejects a bad address, a missing contract or a bad URL", () => {
    expect(DeploymentSchema.safeParse({ ...deployment, vault: "0x123" }).success).toBe(false);
    const { engine: _engine, ...withoutEngine } = deployment;
    expect(DeploymentSchema.safeParse(withoutEngine).success).toBe(false);
    expect(DeploymentSchema.safeParse({ ...deployment, relayerUrl: "not a url" }).success).toBe(false);
  });
});

describe("relayer response schemas", () => {
  it("accepts delivery rows and rejects unknown statuses", () => {
    const row = { deliveryId: "d1", eventName: "release", status: "done", detail: null };
    expect(DeliveriesResponseSchema.parse({ deliveries: [row] }).deliveries).toHaveLength(1);
    expect(DeliveriesResponseSchema.safeParse({ deliveries: [{ ...row, status: "weird" }] }).success).toBe(false);
  });

  it("treats an explain response without text as no answer", () => {
    expect(ExplainResponseSchema.parse({}).text).toBeUndefined();
    expect(ExplainResponseSchema.safeParse({ text: 42 }).success).toBe(false);
  });
});
