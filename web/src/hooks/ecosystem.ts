import { useQuery } from "@tanstack/react-query";
import { decodeAbiParameters, parseEventLogs, type Address, type Hex, type PublicClient } from "viem";
import { usePublicClient } from "wagmi";
import {
  commitmentEngineAbi,
  escrowVaultAbi,
  projectRegistryAbi,
} from "@/generated/abis";
import type { Deployment } from "@/lib/deployment";
import {
  type Commitment,
  type Dependency,
  type Ecosystem,
  type EventKind,
  type Project,
  type Severity,
  type Status,
  type ActionKind,
  type TriggerKind,
  TriggerKind as Trigger,
} from "@/lib/domain";
import { useDeployment } from "./deployment";

export const ECOSYSTEM_KEY = ["ecosystem"] as const;

/** Rebuilds the graph from the registry's events, then reads each commitment's current state. */
export async function loadEcosystem(client: PublicClient, d: Deployment): Promise<Ecosystem> {
  const fromBlock = BigInt(d.deployBlock);
  const registryLogs = parseEventLogs({
    abi: projectRegistryAbi,
    logs: await client.getLogs({ address: d.registry, fromBlock }),
  });

  const projects = new Map<Hex, Project>();
  const dependencies: Dependency[] = [];
  for (const log of registryLogs) {
    switch (log.eventName) {
      case "ProjectRegistered":
        projects.set(log.args.projectId, {
          id: log.args.projectId,
          name: log.args.name,
          repoId: log.args.repoId,
          maintainers: [log.args.maintainer],
        });
        break;
      case "MaintainerAdded":
        projects.get(log.args.projectId)?.maintainers.push(log.args.maintainer);
        break;
      case "MaintainerRemoved": {
        const project = projects.get(log.args.projectId);
        if (project) project.maintainers = project.maintainers.filter((m) => m !== log.args.maintainer);
        break;
      }
      case "DependencyDeclared":
        dependencies.push({ downstream: log.args.downstream, upstream: log.args.upstream });
        break;
    }
  }

  const count = Number(await client.readContract({ address: d.engine, abi: commitmentEngineAbi, functionName: "commitmentCount" }));
  const ids = Array.from({ length: count }, (_, i) => i);

  // Plain parallel reads rather than Multicall3, which a fresh local chain may not have.
  const read = (address: Address, abi: typeof commitmentEngineAbi | typeof escrowVaultAbi, functionName: string, id: number) =>
    client.readContract({ address, abi, functionName, args: [BigInt(id)] } as never);
  const reads = (
    await Promise.all(
      ids.map((id) =>
        Promise.all([
          read(d.engine, commitmentEngineAbi, "getCommitment", id),
          read(d.vault, escrowVaultAbi, "escrowOf", id),
          read(d.engine, commitmentEngineAbi, "configOf", id),
        ]),
      ),
    )
  ).flat() as unknown[];

  const commitments: Commitment[] = ids.map((id) => {
    const c = reads[id * 3] as {
      funder: Address; expiry: number; createdAt: number; status: number; action: number; beneficiary: Address;
      amount: bigint; projectId: Hex; source: Hex; payee: Hex; trigger: number;
    };
    const config = reads[id * 3 + 2] as Hex;
    let eventKind: EventKind | null = null;
    let minSeverity: Severity | null = null;
    if (config !== "0x") {
      const [kind, severity] = decodeAbiParameters([{ type: "uint8" }, { type: "uint8" }], config);
      eventKind = kind as EventKind;
      minSeverity = severity as Severity;
    }
    return {
      id,
      projectId: c.projectId,
      funder: c.funder,
      trigger: c.trigger as TriggerKind,
      source: c.source,
      parentId: c.trigger === Trigger.CommitmentExecuted ? Number(BigInt(c.source)) : null,
      action: c.action as ActionKind,
      status: c.status as Status,
      amount: c.amount,
      escrow: reads[id * 3 + 1] as bigint,
      beneficiary: c.beneficiary,
      payee: c.payee,
      expiry: Number(c.expiry),
      createdAt: Number(c.createdAt),
      eventKind,
      minSeverity,
    };
  });

  return { projects: [...projects.values()], dependencies, commitments };
}

export function useEcosystem() {
  const client = usePublicClient();
  const deployment = useDeployment();
  return useQuery({
    queryKey: ECOSYSTEM_KEY,
    queryFn: () => loadEcosystem(client as PublicClient, deployment),
    enabled: client !== undefined,
    refetchInterval: 5_000,
  });
}
