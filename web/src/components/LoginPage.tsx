import { Check, GitBranch, ShieldCheck, Zap } from "lucide-react";
import { Suspense, lazy, useEffect, useMemo, useState } from "react";
import { useConnect } from "wagmi";
import { ThemeToggle } from "@/components/ThemeToggle";
import { useDeployment } from "@/hooks/deployment";
import { AddressField, ConnectWalletButton, DemoSignIn } from "@/components/login/SignInControls";
import { useAddressChain } from "@/hooks/useAddressChain";
import { useIdle } from "@/lib/idle";
import { usePrefersReducedMotion } from "@/lib/motion";

const BlockScene = lazy(() => import("./login/BlockScene"));

function hasWebGL(): boolean {
  try {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
    // Release the probe context at once: browsers cap live contexts and drop the oldest.
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    return !!gl;
  } catch {
    return false;
  }
}

/** Fewer blocks on small screens, where the brand panel is short. */
const LARGE_SCREEN_PX = 1024;
const BLOCKS_SMALL_SCREEN = 14;
const BLOCKS_LARGE_SCREEN = 28;

const POINTS = [
  { icon: GitBranch, text: "Funding that follows your dependency graph" },
  { icon: Zap, text: "Pays out the moment an upstream release breaks you" },
  { icon: ShieldCheck, text: "Escrowed on-chain, released only by its own rules" },
] as const;

/** Sign-in screen: Kascade signs in with a wallet, so there is no password to keep. */
export function LoginPage() {
  const { demoMode, accounts } = useDeployment();
  const { connect, connectors, isPending } = useConnect();
  const dev = connectors.find((c) => c.id === "kascade-dev");
  const reduced = usePrefersReducedMotion();
  const webgl = useMemo(hasWebGL, []);
  // The 3D scene is decoration: fetch it only once the sign-in form is up and the browser is idle.
  const idle = useIdle();
  const total = useMemo(() => (window.innerWidth < LARGE_SCREEN_PX ? BLOCKS_SMALL_SCREEN : BLOCKS_LARGE_SCREEN), []);

  const chain = useAddressChain(total, reduced);
  const { shown, pulseKey, ready } = chain;
  const [demoPending, setDemoPending] = useState(false);

  // The demo wallet plays the same assembly with its address, then signs in.
  useEffect(() => {
    if (ready && demoPending && dev) {
      setDemoPending(false);
      connect({ connector: dev });
    }
  }, [ready, demoPending, dev, connect]);

  const startDemo = () => {
    const demo = accounts[0]?.address;
    if (!demo) return connect({ connector: dev! });
    chain.fill(demo);
    setDemoPending(true);
  };

  return (
    <div className="flex min-h-screen flex-col lg:flex-row">
      {/* Brand side: 60% of the screen. */}
      <section
        className="hero relative isolate flex flex-col justify-between overflow-hidden px-8 py-8 text-white sm:px-12 lg:w-3/5 lg:py-12"
        aria-label="About Kascade"
      >
        {webgl && idle && (
          <div className="absolute inset-0 -z-10">
            <Suspense fallback={null}>
              <BlockScene linked={shown} total={total} pulseKey={pulseKey} reduced={reduced} />
            </Suspense>
          </div>
        )}
        <div className="flex items-center gap-3">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-white/10 ring-1 ring-white/20">
            <svg viewBox="0 0 32 32" className="h-5 w-5" aria-hidden>
              <path d="M7 8h6v6H7zM13 14h6v6h-6zM19 20h6v5h-6z" fill="currentColor" />
            </svg>
          </span>
          <span className="font-display text-lg font-semibold tracking-tight">Kascade</span>
        </div>

        <div className="my-10 max-w-xl lg:my-0">
          <h1 className="font-display text-5xl font-bold tracking-tight sm:text-6xl">Kascade</h1>
          <p className="mt-4 text-xl font-medium text-white/90">One release falls, and the funding follows.</p>
          <span className="mt-6 block h-px w-24 bg-white/40" aria-hidden />
          <ul className="mt-6 space-y-3">
            {POINTS.map(({ icon: Icon, text }) => (
              <li key={text} className="flex items-center gap-3 text-sm text-white/80">
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-white/10">
                  <Icon className="h-3.5 w-3.5" aria-hidden />
                </span>
                {text}
              </li>
            ))}
          </ul>
        </div>

        <div className="flex items-end justify-between gap-4">
          <p className="hidden text-xs text-white/55 lg:block">
            Escrow and payouts run on Ethereum smart contracts. Events are signed with EIP-712.
          </p>
          <p
            className={`inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold transition-opacity duration-500 ${ready ? "opacity-100" : "opacity-0"}`}
            aria-hidden={!ready}
          >
            <Check className="h-3.5 w-3.5" aria-hidden />
            Chain linked
          </p>
        </div>
      </section>

      {/* Sign-in side: the remaining 40%. */}
      <main className="relative flex flex-1 items-center justify-center bg-bg px-6 py-12 sm:px-10">
        <div className="absolute right-5 top-5">
          <ThemeToggle />
        </div>
        <div className="w-full max-w-sm">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-cyan">Welcome</p>
          <h2 className="mt-2 font-display text-3xl font-bold tracking-tight">Sign in to Kascade</h2>
          <p className="mt-2 text-sm text-muted">
            Connect a wallet to fund commitments, claim bounties and approve fixes.
          </p>

          <div className="panel mt-8 space-y-3 p-5">
            <AddressField chain={chain} />
            <ConnectWalletButton chain={chain} />
            {demoMode && dev && <DemoSignIn busy={isPending || demoPending} onStart={startDemo} />}
          </div>

          <p className="mt-6 text-xs leading-relaxed text-muted">
            Kascade never asks for a password or seed phrase. Your wallet signs each action, and you can review it
            before it is sent.
          </p>
        </div>
      </main>
    </div>
  );
}
