import { useMemo } from "react";
import { useAccount } from "wagmi";
import type { Address } from "viem";
import type { Commitment, Ecosystem, Project } from "@/lib/domain";
import { ActionKind } from "@/lib/domain";

const same = (a?: Address, b?: Address): boolean => !!a && !!b && a.toLowerCase() === b.toLowerCase();

/** What the connected account may do, derived from the registry's maintainer lists. */
export function useViewer(ecosystem: Ecosystem | undefined) {
  const { address } = useAccount();
  return useMemo(() => {
    const projects = ecosystem?.projects ?? [];
    const maintains = (project: Project | undefined): boolean =>
      !!project && !!address && project.maintainers.some((m) => same(m, address));
    const byId = new Map(projects.map((p) => [p.id, p]));
    return {
      address,
      maintainedProjects: projects.filter(maintains),
      /** The project whose maintainers approve this commitment's fix (the upstream for a patch bounty). */
      approverOf: (c: Commitment): Project | undefined => byId.get(c.action === ActionKind.PatchBounty ? c.source : c.projectId),
      canApprove: (c: Commitment): boolean => maintains(byId.get(c.action === ActionKind.PatchBounty ? c.source : c.projectId)),
      canApproveSubscription: (c: Commitment): boolean => {
        const gate =
          c.parentId === null
            ? byId.get(c.source)
            : byId.get(ecosystem?.commitments[c.parentId]?.projectId as never);
        return maintains(gate);
      },
      isFunder: (c: Commitment): boolean => same(c.funder, address),
      isClaimant: (c: Commitment): boolean => same(c.beneficiary, address),
    };
  }, [address, ecosystem]);
}
