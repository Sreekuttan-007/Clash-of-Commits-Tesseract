import { Suspense, lazy } from "react";
import { useAccount } from "wagmi";
import { LoginPage } from "@/components/LoginPage";

/** Loaded on demand: the graph, the cascade animation and the builder are not needed to sign in. */
const Workspace = lazy(() => import("./Workspace"));

const Blank = () => <div className="min-h-screen bg-bg" aria-busy="true" />;

/** Sign-in gate: the sign-in page until a wallet is connected, then the workspace. */
export function App() {
  const { isConnected, status } = useAccount();
  // While a remembered wallet reconnects, show nothing rather than flashing the sign-in page.
  if (status === "reconnecting") return <Blank />;
  if (!isConnected) return <LoginPage />;
  return (
    <Suspense fallback={<Blank />}>
      <Workspace />
    </Suspense>
  );
}
