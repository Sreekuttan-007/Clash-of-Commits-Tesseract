import "@rainbow-me/rainbowkit/styles.css";
import "./index.css";
import { RainbowKitProvider, darkTheme, lightTheme } from "@rainbow-me/rainbowkit";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { StrictMode, useMemo } from "react";
import { createRoot } from "react-dom/client";
import { WagmiProvider } from "wagmi";
import { App } from "./App";
import { Button } from "./components/ui/button";
import { Skeleton } from "./components/ui/skeleton";
import { DeploymentProvider } from "./hooks/deployment";
import { TxProvider } from "./hooks/tx";
import { loadDeployment, type Deployment } from "./lib/deployment";
import { useTheme } from "./lib/theme";
import { createAppConfig } from "./wallet/wagmi";

const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 2_000, retry: 1 } } });

function Providers({ deployment }: { deployment: Deployment }) {
  const config = useMemo(() => createAppConfig(deployment), [deployment]);
  const theme = useTheme();
  const options = {
    accentColor: theme === "light" ? "#0b7490" : "#22d3ee",
    accentColorForeground: theme === "light" ? "#ffffff" : "#0a0f1f",
    borderRadius: "medium",
  } as const;
  return (
    <WagmiProvider config={config} reconnectOnMount>
      <QueryClientProvider client={queryClient}>
        <RainbowKitProvider theme={theme === "light" ? lightTheme(options) : darkTheme(options)} modalSize="compact">
          <DeploymentProvider deployment={deployment}>
            <TxProvider>
              <App />
            </TxProvider>
          </DeploymentProvider>
        </RainbowKitProvider>
      </QueryClientProvider>
    </WagmiProvider>
  );
}

/** Waits for /deployment.json, which `npm run dev` writes once the contracts are deployed. */
function Gate() {
  const { data, error, refetch, isLoading } = useQuery({
    queryKey: ["deployment"],
    queryFn: loadDeployment,
    retry: 20,
    retryDelay: 1_500,
  });

  if (data) return <Providers deployment={data} />;
  return (
    <main className="mx-auto max-w-xl space-y-4 p-8">
      <h1 className="text-3xl font-bold">Kascade</h1>
      {isLoading ? (
        <>
          <p className="text-muted" role="status">
            Waiting for the local chain and contracts…
          </p>
          <Skeleton className="h-24" />
        </>
      ) : (
        <>
          <p role="alert" className="text-bad">
            {error?.message}
          </p>
          <p className="text-sm text-muted">
            Start everything with <code>npm run dev</code>. It launches Anvil, deploys and seeds the contracts, and
            starts the relayer.
          </p>
          <Button onClick={() => void refetch()}>Try again</Button>
        </>
      )}
    </main>
  );
}

const rootElement = document.getElementById("root");
if (!rootElement) throw new Error('index.html must contain an element with id "root".');

createRoot(rootElement).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <Gate />
    </QueryClientProvider>
  </StrictMode>,
);
