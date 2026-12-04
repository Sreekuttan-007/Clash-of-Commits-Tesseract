import { useCallback, useEffect, useState } from "react";
import type { Address, Hex } from "viem";
import { addresses, publicClient } from "./chain";
import { commitmentEngineAbi, projectRegistryAbi } from "./generated/abis";

export const STATUS = ["Open", "Triggered", "Submitted", "Executed", "Refunded"] as const;

export interface Project { id: Hex; name: string; maintainer: Address; upstreams: readonly Hex[] }
export interface Commitment {
  id: number; trigger: number; action: number; status: number;
  amount: bigint; projectId: Hex; source: Hex; beneficiary: Address;
}

/** Polls projects and commitments from the chain. */
export function useEcosystem() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [commitments, setCommitments] = useState<Commitment[]>([]);
  const [error, setError] = useState<string>();

  const refresh = useCallback(async () => {
    if (!addresses) return setError("No deployment found. Run npm run deploy.");
    try {
      const registry = { address: addresses.registry, abi: projectRegistryAbi } as const;
      const engine = { address: addresses.engine, abi: commitmentEngineAbi } as const;
      const ids = await publicClient.readContract({ ...registry, functionName: "allProjectIds" });
      const nextProjects = await Promise.all(ids.map(async (id) => {
        const [maintainer, name, upstreams] = await publicClient.readContract({ ...registry, functionName: "getProject", args: [id] });
        return { id, name, maintainer, upstreams };
      }));
      const count = await publicClient.readContract({ ...engine, functionName: "commitmentCount" });
      const nextCommitments = await Promise.all(Array.from({ length: Number(count) }, async (_, i) => {
        const c = await publicClient.readContract({ ...engine, functionName: "getCommitment", args: [BigInt(i)] });
        return { ...c, id: i };
      }));
      setProjects(nextProjects);
      setCommitments(nextCommitments);
      setError(undefined);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    void refresh();
    const timer = setInterval(refresh, 1500);
    return () => clearInterval(timer);
  }, [refresh]);

  return { projects, commitments, error, refresh };
}
