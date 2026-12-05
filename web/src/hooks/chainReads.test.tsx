import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { encodeAbiParameters } from "viem";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DeploymentProvider } from "@/hooks/deployment";
import type { Deployment } from "@/lib/deployment";
import { ActionKind, EventKind, Severity, Status, TriggerKind } from "@/lib/domain";
import { LIB_A, PROJECT_B } from "@/test-fixtures";
import { useActivity, useLiveRefresh } from "./activity";
import { useEcosystem } from "./ecosystem";

const A = "0x5FbDB2315678afecb367f032d93F642f64180aa3" as const;
const MAINTAINER = "0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65";
const deployment = {
  chainId: 31337,
  deployBlock: 1,
  rpcUrl: "http://anvil",
  relayerUrl: "http://relayer",
  demoMode: true,
  accounts: [],
  registry: "0x0000000000000000000000000000000000000001",
  vault: "0x0000000000000000000000000000000000000002",
  engine: "0x0000000000000000000000000000000000000003",
  adapter: A,
  trampoline: A,
  releaseSeverityCondition: A,
  maintainerApprovalCondition: "0x0000000000000000000000000000000000000004",
  blastRadius: A,
} as Deployment;

/** A fake chain: logs per contract address (already decoded) and contract reads by function name. */
const node = vi.hoisted(() => {
  const reads: Record<string, (args?: readonly unknown[]) => unknown> = {};
  const watchers: (() => void)[] = [];
  return { logs: new Map<string, unknown[]>(), reads, watchers };
});
vi.mock("viem", async (original) => ({
  ...(await original<typeof import("viem")>()),
  // Logs in the fake chain are already decoded, so decoding passes them through.
  parseEventLogs: ({ logs }: { logs: unknown[] }) => logs,
}));
vi.mock("wagmi", () => ({
  usePublicClient: () => ({
    getLogs: async ({ address }: { address: string }) => node.logs.get(address) ?? [],
    getBlock: async ({ blockNumber }: { blockNumber: bigint }) => ({ timestamp: blockNumber * 10n }),
    readContract: async ({ functionName, args }: { functionName: string; args?: readonly unknown[] }) =>
      node.reads[functionName]!(args),
  }),
  useWatchContractEvent: ({ onLogs }: { onLogs: () => void }) => node.watchers.push(onLogs),
}));

function wrapper({ children }: { children: ReactNode }) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return (
    <QueryClientProvider client={client}>
      <DeploymentProvider deployment={deployment}>{children}</DeploymentProvider>
    </QueryClientProvider>
  );
}

const log = (eventName: string, args: Record<string, unknown>, blockNumber: bigint, logIndex: number) => ({
  eventName,
  args,
  transactionHash: `0x${blockNumber.toString(16).padStart(64, "0")}`,
  blockNumber,
  logIndex,
});

beforeEach(() => {
  node.logs.clear();
  node.watchers.length = 0;
});

describe("useEcosystem", () => {
  it("replays the registry and reads every commitment's state", async () => {
    node.logs.set(deployment.registry, [
      log("ProjectRegistered", { projectId: LIB_A, name: "acme/lib-a", repoId: 1n, maintainer: MAINTAINER }, 2n, 0),
      log(
        "ProjectRegistered",
        { projectId: PROJECT_B, name: "acme/project-b", repoId: 2n, maintainer: MAINTAINER },
        2n,
        1,
      ),
      log("MaintainerAdded", { projectId: LIB_A, maintainer: A }, 3n, 0),
      log("MaintainerRemoved", { projectId: LIB_A, maintainer: MAINTAINER }, 3n, 1),
      log("DependencyDeclared", { downstream: PROJECT_B, upstream: LIB_A }, 3n, 2),
    ]);
    const config = encodeAbiParameters([{ type: "uint8" }, { type: "uint8" }], [EventKind.Release, Severity.Major]);
    node.reads = {
      commitmentCount: () => 2n,
      getCommitment: (args) => ({
        projectId: PROJECT_B,
        funder: MAINTAINER,
        trigger: args?.[0] === 0n ? TriggerKind.UpstreamEvent : TriggerKind.CommitmentExecuted,
        source: args?.[0] === 0n ? LIB_A : `0x${"00".repeat(32)}`,
        action: ActionKind.Bounty,
        status: Status.Open,
        amount: 5n,
        beneficiary: A,
        payee: `0x${"00".repeat(32)}`,
        expiry: 100n,
        createdAt: 50n,
      }),
      escrowOf: () => 5n,
      configOf: (args) => (args?.[0] === 0n ? config : "0x"),
    };

    const { result } = renderHook(() => useEcosystem(), { wrapper });
    await waitFor(() => expect(result.current.data).toBeDefined());
    const eco = result.current.data!;
    expect(eco.projects.find((p) => p.id === LIB_A)?.maintainers).toEqual([A]);
    expect(eco.dependencies).toEqual([{ downstream: PROJECT_B, upstream: LIB_A }]);
    expect(eco.commitments[0]).toMatchObject({
      id: 0,
      parentId: null,
      eventKind: EventKind.Release,
      minSeverity: Severity.Major,
    });
    expect(eco.commitments[1]).toMatchObject({ id: 1, parentId: 0, eventKind: null, escrow: 5n, expiry: 100 });
  });
});

describe("useActivity and useLiveRefresh", () => {
  it("merges every contract's events newest first, with block times, and marks only new ones as seen", async () => {
    node.logs.set(deployment.engine, [log("CommitmentTriggered", { id: 0n }, 5n, 1)]);
    node.logs.set(A, [log("EventAccepted", { eventId: "0x01" }, 5n, 0)]);
    node.logs.set(deployment.vault, [log("Withdrawn", { account: A }, 7n, 0)]);

    const { result } = renderHook(
      () => {
        useLiveRefresh();
        return useActivity();
      },
      { wrapper },
    );
    await waitFor(() => expect(result.current.data).toHaveLength(3));
    expect(result.current.data!.map((e) => e.name)).toEqual(["Withdrawn", "CommitmentTriggered", "EventAccepted"]);
    expect(result.current.data![0]).toMatchObject({ timestamp: 70, seenAt: 0 });

    // A new event arrives and a contract watcher fires: it is refetched and gets a `seenAt`.
    node.logs.set(deployment.vault, [log("Withdrawn", { account: A }, 7n, 0), log("Withdrawn", { account: A }, 8n, 0)]);
    expect(node.watchers.length).toBeGreaterThanOrEqual(4); // engine, vault, adapter, approval (per render)
    node.watchers[0]!();
    await waitFor(() => expect(result.current.data).toHaveLength(4));
    expect(result.current.data![0]!.seenAt).toBeGreaterThan(0);
  });
});
