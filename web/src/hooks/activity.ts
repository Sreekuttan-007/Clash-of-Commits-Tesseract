import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef } from "react";
import { parseEventLogs, type Hex, type PublicClient } from "viem";
import { usePublicClient, useWatchContractEvent } from "wagmi";
import { commitmentEngineAbi, escrowVaultAbi, eventAdapterAbi, maintainerApprovalConditionAbi } from "@/generated/abis";
import type { Deployment } from "@/lib/deployment";
import type { ActivityEntry } from "@/lib/domain";

export type { ActivityEntry };
import { useContracts, useDeployment } from "./deployment";
import { ECOSYSTEM_KEY } from "./ecosystem";

const ACTIVITY_KEY = ["activity"] as const;

const SOURCES = (d: Deployment) =>
  [
    { address: d.engine, abi: commitmentEngineAbi },
    { address: d.adapter, abi: eventAdapterAbi },
    { address: d.maintainerApprovalCondition, abi: maintainerApprovalConditionAbi },
    { address: d.vault, abi: escrowVaultAbi },
  ] as const;

/** Every lifecycle event the contracts emitted since deployment, newest first. */
async function loadActivity(client: PublicClient, d: Deployment): Promise<ActivityEntry[]> {
  const fromBlock = BigInt(d.deployBlock);
  const entries: Omit<ActivityEntry, "timestamp">[] = [];

  for (const source of SOURCES(d)) {
    const logs = await client.getLogs({ address: source.address, fromBlock });
    for (const log of parseEventLogs({ abi: source.abi, logs: logs }) as unknown as {
      eventName: string;
      args: Record<string, unknown>;
      transactionHash: Hex;
      blockNumber: bigint;
      logIndex: number;
    }[]) {
      entries.push({
        id: `${log.transactionHash}-${log.logIndex}`,
        name: log.eventName,
        args: log.args ?? {},
        txHash: log.transactionHash,
        blockNumber: log.blockNumber,
        logIndex: log.logIndex,
      });
    }
  }

  const blocks = [...new Set(entries.map((e) => e.blockNumber))];
  const times = new Map<bigint, number>();
  await Promise.all(
    blocks.map(async (blockNumber) => {
      const block = await client.getBlock({ blockNumber });
      times.set(blockNumber, Number(block.timestamp));
    }),
  );

  return entries
    .map((e) => ({ ...e, timestamp: times.get(e.blockNumber) ?? 0 }))
    .sort((a, b) => Number(b.blockNumber - a.blockNumber) || b.logIndex - a.logIndex);
}

/** Every contract event since deployment, newest first; new arrivals get a `seenAt` for the graph pulses. */
export function useActivity() {
  const client = usePublicClient();
  const deployment = useDeployment();
  const seen = useRef(new Map<string, number>());
  const initialised = useRef(false);

  const query = useQuery({
    queryKey: ACTIVITY_KEY,
    queryFn: async () => {
      const entries = await loadActivity(client as PublicClient, deployment);
      // Entries present on first load are history; anything new afterwards gets a `seenAt`.
      const now = Date.now();
      for (const entry of entries) {
        if (!seen.current.has(entry.id)) seen.current.set(entry.id, initialised.current ? now : 0);
      }
      initialised.current = true;
      return entries.map((entry) => ({ ...entry, seenAt: seen.current.get(entry.id) }));
    },
    enabled: client !== undefined,
    refetchInterval: 5_000,
  });
  return query;
}

/** Refreshes the graph and the feed the moment any contract emits an event. */
export function useLiveRefresh(): void {
  const queryClient = useQueryClient();
  const { engine, vault, adapter, approval } = useContracts();
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ECOSYSTEM_KEY });
    void queryClient.invalidateQueries({ queryKey: ACTIVITY_KEY });
  };
  useWatchContractEvent({ ...engine, onLogs: refresh });
  useWatchContractEvent({ ...vault, onLogs: refresh });
  useWatchContractEvent({ ...adapter, onLogs: refresh });
  useWatchContractEvent({ ...approval, onLogs: refresh });
}

const FIRE_EVENTS = new Set(["CommitmentTriggered", "CommitmentExecuted"]);

/** A trigger or execution first seen within the last `windowMs`. */
const isFreshFire = (
  entry: ActivityEntry,
  windowMs: number,
  now: number,
): entry is ActivityEntry & { seenAt: number } =>
  entry.seenAt !== undefined && entry.seenAt !== 0 && now - entry.seenAt <= windowMs && FIRE_EVENTS.has(entry.name);

/** Marks which commitments just fired, so the graph can pulse along the chain that led to them. */
export function recentFires(entries: ActivityEntry[] | undefined, windowMs = 4_000, now = Date.now()) {
  const fires: { id: number; depth: number; seenAt: number }[] = [];
  for (const entry of entries ?? []) {
    if (isFreshFire(entry, windowMs, now))
      fires.push({ id: Number(entry.args.id), depth: Number(entry.args.depth ?? 0), seenAt: entry.seenAt });
  }
  return fires;
}
