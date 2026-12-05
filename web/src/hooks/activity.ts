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

/** A decoded log, in the fields the feed keeps. */
interface DecodedLog {
  eventName: string;
  args: Record<string, unknown>;
  transactionHash: Hex;
  blockNumber: bigint;
  logIndex: number;
}

/** One contract's events since deployment, decoded with its ABI. */
async function logsOf(client: PublicClient, source: ReturnType<typeof SOURCES>[number], fromBlock: bigint) {
  const logs = await client.getLogs({ address: source.address, fromBlock });
  return parseEventLogs({ abi: source.abi, logs }) as unknown as DecodedLog[];
}

const toEntry = (log: DecodedLog): Omit<ActivityEntry, "timestamp"> => ({
  id: `${log.transactionHash}-${log.logIndex}`,
  name: log.eventName,
  args: log.args ?? {},
  txHash: log.transactionHash,
  blockNumber: log.blockNumber,
  logIndex: log.logIndex,
});

/** Block timestamps (unix seconds) for a set of blocks, read in parallel. */
async function blockTimes(client: PublicClient, blocks: Iterable<bigint>): Promise<Map<bigint, number>> {
  const pairs = await Promise.all(
    [...new Set(blocks)].map(async (blockNumber) => {
      const block = await client.getBlock({ blockNumber });
      return [blockNumber, Number(block.timestamp)] as const;
    }),
  );
  return new Map(pairs);
}

/** Every lifecycle event the contracts emitted since deployment, newest first. */
async function loadActivity(client: PublicClient, d: Deployment): Promise<ActivityEntry[]> {
  const fromBlock = BigInt(d.deployBlock);
  const perSource = await Promise.all(SOURCES(d).map((source) => logsOf(client, source, fromBlock)));
  const entries = perSource.flat().map(toEntry);
  const times = await blockTimes(
    client,
    entries.map((e) => e.blockNumber),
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
