import { useQuery } from "@tanstack/react-query";
import { decodeAbiParameters, parseEventLogs, type Hex, type PublicClient } from "viem";
import { usePublicClient } from "wagmi";
import { commitmentEngineAbi, escrowVaultAbi, projectRegistryAbi } from "@/generated/abis";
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

type RegistryLog = ReturnType<typeof parseEventLogs<typeof projectRegistryAbi>>[number];

/** Applies one registry event to the projects and dependencies built so far. */
function applyRegistryLog(log: RegistryLog, projects: Map<Hex, Project>, dependencies: Dependency[]): void {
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

/** Projects and dependency edges, replayed from the registry's events since deployment. */
async function loadGraph(client: PublicClient, d: Deployment) {
  const logs = parseEventLogs({
    abi: projectRegistryAbi,
    logs: await client.getLogs({ address: d.registry, fromBlock: BigInt(d.deployBlock) }),
  });
  const projects = new Map<Hex, Project>();
  const dependencies: Dependency[] = [];
  for (const log of logs) applyRegistryLog(log, projects, dependencies);
  return { projects: [...projects.values()], dependencies };
}

/** Commitment, escrow and trigger config for every commitment id, read in parallel. */
async function readCommitments(client: PublicClient, d: Deployment) {
  const count = Number(
    await client.readContract({ address: d.engine, abi: commitmentEngineAbi, functionName: "commitmentCount" }),
  );
  // Plain parallel reads rather than Multicall3, which a fresh local chain may not have.
  // Each read is fully typed by the ABI, so the commitment fields below need no casts.
  return Promise.all(
    Array.from({ length: count }, (_, id) => {
      const args = [BigInt(id)] as const;
      return Promise.all([
        client.readContract({ address: d.engine, abi: commitmentEngineAbi, functionName: "getCommitment", args }),
        client.readContract({ address: d.vault, abi: escrowVaultAbi, functionName: "escrowOf", args }),
        client.readContract({ address: d.engine, abi: commitmentEngineAbi, functionName: "configOf", args }),
      ]);
    }),
  );
}

type CommitmentRow = Awaited<ReturnType<typeof readCommitments>>[number];

/** An event trigger's (kind, minimum severity), or nulls for other triggers (empty config). */
function decodeConfig(config: Hex): { eventKind: EventKind | null; minSeverity: Severity | null } {
  if (config === "0x") return { eventKind: null, minSeverity: null };
  const [kind, severity] = decodeAbiParameters([{ type: "uint8" }, { type: "uint8" }], config);
  return { eventKind: kind as EventKind, minSeverity: severity as Severity };
}

function toCommitment([c, escrow, config]: CommitmentRow, id: number): Commitment {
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
    escrow,
    beneficiary: c.beneficiary,
    payee: c.payee,
    expiry: Number(c.expiry),
    createdAt: Number(c.createdAt),
    ...decodeConfig(config),
  };
}

/** Rebuilds the graph from the registry's events, then reads each commitment's current state. */
async function loadEcosystem(client: PublicClient, d: Deployment): Promise<Ecosystem> {
  const [graph, rows] = await Promise.all([loadGraph(client, d), readCommitments(client, d)]);
  return { ...graph, commitments: rows.map(toCommitment) };
}

/** The whole ecosystem (projects, edges, commitments), refreshed every 5 s and on contract events. */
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
