import { createContext, useContext, type ReactNode } from "react";
import type { Deployment } from "@/lib/deployment";
import {
  blastRadiusAbi,
  commitmentEngineAbi,
  escrowVaultAbi,
  eventAdapterAbi,
  maintainerApprovalConditionAbi,
  projectRegistryAbi,
} from "@/generated/abis";

const DeploymentContext = createContext<Deployment | null>(null);

/** Makes the deployment (addresses, chain, demo accounts) available to every hook below it. */
export function DeploymentProvider({ deployment, children }: { deployment: Deployment; children: ReactNode }) {
  return <DeploymentContext.Provider value={deployment}>{children}</DeploymentContext.Provider>;
}

/** The deployment the app was loaded with. Throws outside `DeploymentProvider`. */
export function useDeployment(): Deployment {
  const value = useContext(DeploymentContext);
  if (!value) throw new Error("useDeployment must be used inside DeploymentProvider");
  return value;
}

/** Address + ABI pairs, ready to spread into wagmi calls. */
export function useContracts() {
  const d = useDeployment();
  return {
    engine: { address: d.engine, abi: commitmentEngineAbi },
    vault: { address: d.vault, abi: escrowVaultAbi },
    registry: { address: d.registry, abi: projectRegistryAbi },
    adapter: { address: d.adapter, abi: eventAdapterAbi },
    approval: { address: d.maintainerApprovalCondition, abi: maintainerApprovalConditionAbi },
    blast: { address: d.blastRadius, abi: blastRadiusAbi },
  } as const;
}
