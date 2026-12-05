import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import type { ReactElement } from "react";
import { DeploymentProvider } from "@/hooks/deployment";
import type { Deployment } from "@/lib/deployment";

const A = "0x5FbDB2315678afecb367f032d93F642f64180aa3" as const;

const testDeployment: Deployment = {
  chainId: 31337,
  deployBlock: 0,
  rpcUrl: "http://127.0.0.1:8545",
  relayerUrl: "http://relayer.test",
  demoMode: true,
  accounts: [{ label: "Contributor", address: "0x976EA74026E726554dB657fA54763abd0C3a0aa9" }],
  registry: A,
  vault: A,
  trampoline: A,
  adapter: A,
  engine: A,
  releaseSeverityCondition: A,
  maintainerApprovalCondition: A,
  blastRadius: A,
};

/** Renders inside the providers components expect: a fresh query cache and a deployment. */
export function renderWithProviders(ui: ReactElement, deployment: Deployment = testDeployment) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <DeploymentProvider deployment={deployment}>{ui}</DeploymentProvider>
    </QueryClientProvider>,
  );
}
