import { ConnectButton } from "@rainbow-me/rainbowkit";
import * as Tabs from "@radix-ui/react-tabs";
import { Activity as ActivityIcon, GitBranch, Hammer, ListChecks, LogOut } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAccount, useDisconnect } from "wagmi";
import { AccountSwitcher } from "@/components/AccountSwitcher";
import { ActivityFeed } from "@/components/ActivityFeed";
import { BlastRadiusPanel } from "@/components/BlastRadiusPanel";
import { BountyBoard } from "@/components/BountyBoard";
import { CommitmentBuilder } from "@/components/CommitmentBuilder";
import { DemoPanel } from "@/components/DemoPanel";
import { DetailPanel } from "@/components/DetailPanel";
import { GraphTable } from "@/components/GraphTable";
import { Hero } from "@/components/Hero";
import { LoginPage } from "@/components/LoginPage";
import { Sidebar, type NavGroup } from "@/components/Sidebar";
import { StatsStrip } from "@/components/StatsStrip";
import { ThemeToggle } from "@/components/ThemeToggle";
import { TxToasts } from "@/components/TxToasts";
import { EcosystemGraph } from "@/components/graph/EcosystemGraph";
import { Card, CardContent } from "@/components/ui/card";
import { recentFires, useActivity, useLiveRefresh } from "@/hooks/activity";
import { useCascadePlayer } from "@/hooks/cascadePlayer";
import { cascadeFromActivity, cascadeSignature } from "@/lib/cascade";
import { shortAddress } from "@/lib/format";
import { TYPED_ADDRESS_KEY } from "@/components/LoginPage";
import { useContracts, useDeployment } from "@/hooks/deployment";
import { useEcosystem } from "@/hooks/ecosystem";
import { useTx } from "@/hooks/tx";
import { useViewer } from "@/hooks/viewer";
import type { GraphSelection } from "@/lib/graph";

const NAV: readonly NavGroup[] = [
  {
    title: "Workspace",
    items: [
      { value: "graph", label: "Ecosystem", icon: GitBranch },
      { value: "activity", label: "Activity", icon: ActivityIcon },
    ],
  },
  {
    title: "Funding",
    items: [
      { value: "create", label: "Create", icon: Hammer },
      { value: "bounties", label: "Bounty board", icon: ListChecks },
    ],
  },
];
const TABS = NAV.flatMap((g) => g.items);
const PAGE_TITLE: Record<string, string> = { graph: "Ecosystem", activity: "Activity", create: "Create commitment", bounties: "Bounty board" };

const NO_IDS: ReadonlySet<never> = new Set();

export function App() {
  const deployment = useDeployment();
  const { isConnected, status, address } = useAccount();
  // If the person typed an address on the sign-in page and then connected another wallet, say so.
  const [typedAddress, setTypedAddress] = useState<string | null>(() => {
    try {
      return sessionStorage.getItem(TYPED_ADDRESS_KEY);
    } catch {
      return null;
    }
  });
  const mismatch = isConnected && address && typedAddress && typedAddress.toLowerCase() !== address.toLowerCase();
  const dismissMismatch = () => {
    try {
      sessionStorage.removeItem(TYPED_ADDRESS_KEY);
    } catch {
      // nothing stored
    }
    setTypedAddress(null);
  };
  const { disconnect } = useDisconnect();
  const ecosystem = useEcosystem();
  const activity = useActivity();
  const viewer = useViewer(ecosystem.data);
  const tx = useTx();
  useLiveRefresh();

  const [tab, setTab] = useState<string>("graph");
  const [selected, setSelected] = useState<string | undefined>();
  // The side panel opens from the table only; a graph click just shows the explainer bubble.
  const [panelNode, setPanelNode] = useState<string | undefined>();
  const openPanel = useCallback((nodeId: string) => {
    setSelected(nodeId);
    setPanelNode(nodeId);
  }, []);
  const [affected, setAffected] = useState<{ commitments: ReadonlySet<number>; projects: ReadonlySet<string> }>({
    commitments: NO_IDS,
    projects: NO_IDS,
  });
  const [builderBusy, setBuilderBusy] = useState(false);

  // Re-evaluate the pulse window once a second so finished pulses clear.
  const [, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 1_000);
    return () => clearInterval(id);
  }, []);
  const pulses = recentFires(activity.data);

  // Cascades: a live one plays by itself when its events arrive; the preview plays on request.
  const player = useCascadePlayer();
  const playedTx = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!ecosystem.data) return;
    // Events of one cascade can arrive in several batches; wait until they settle.
    const id = setTimeout(() => {
      const live = cascadeFromActivity(activity.data, ecosystem.data!);
      // Plays again in full if later events of the same transaction arrive in another batch.
      if (live?.txHash && cascadeSignature(live) !== playedTx.current) {
        playedTx.current = cascadeSignature(live);
        player.play(live);
      }
    }, 700);
    return () => clearTimeout(id);
  }, [activity.data, ecosystem.data, player.play]); // eslint-disable-line react-hooks/exhaustive-deps

  const selection: GraphSelection = useMemo(
    () => ({ node: selected, affectedCommitments: affected.commitments, affectedProjects: affected.projects }),
    [selected, affected],
  );
  const onAffected = useCallback((commitments: Set<number>, projects: Set<string>) => setAffected({ commitments, projects }), []);

  const { engine } = useContracts();
  const eco = ecosystem.data;
  const dependenciesOf = useCallback(
    (projectId: string) => {
      const ids = new Set(eco?.dependencies.filter((d) => d.downstream === projectId).map((d) => d.upstream));
      return (eco?.projects ?? []).filter((p) => ids.has(p.id));
    },
    [eco],
  );

  // While a remembered wallet reconnects, show nothing rather than flashing the sign-in page.
  if (status === "reconnecting") return <div className="min-h-screen bg-bg" aria-busy="true" />;
  if (!isConnected) return <LoginPage />;

  return (
    <Tabs.Root value={tab} onValueChange={setTab} orientation="vertical" className="flex min-h-screen">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[70] focus:rounded-lg focus:bg-cyan focus:px-4 focus:py-2 focus:text-bg">
        Skip to content
      </a>

      <Sidebar
        groups={NAV}
        footer={
          <div className="space-y-2">
            {deployment.demoMode && (
              <p className="rounded-lg bg-surface-2 px-3 py-2 text-xs text-muted">
                <span className="font-semibold text-fg">Local demo</span> on chain {deployment.chainId}
              </p>
            )}
            <button
              type="button"
              onClick={() => disconnect()}
              className="flex h-8 w-full items-center gap-2 rounded-lg px-3 text-xs font-medium text-muted transition-colors hover:bg-surface-2 hover:text-fg"
            >
              <LogOut className="h-4 w-4" aria-hidden />
              Sign out
            </button>
          </div>
        }
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex min-h-16 flex-wrap items-center justify-between gap-3 border-b border-line bg-bg/85 px-5 py-2 backdrop-blur sm:px-8">
          <div className="flex items-center gap-3">
            <h1 className="font-sans text-xs font-semibold uppercase tracking-[0.14em] text-muted">
              <span className="sr-only">Kascade: </span>
              {PAGE_TITLE[tab]}
            </h1>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            {deployment.demoMode && <AccountSwitcher />}
            <ConnectButton showBalance={false} chainStatus="icon" accountStatus="address" />
            <ThemeToggle />
          </div>
        </header>

        {/* Phones have no sidebar: the same tabs as a scrolling strip. */}
        <Tabs.List aria-label="Sections" className="flex gap-1 overflow-x-auto border-b border-line px-4 py-2 md:hidden">
          {TABS.map(({ value, label, icon: Icon }) => (
            <Tabs.Trigger
              key={value}
              value={value}
              className="inline-flex h-9 shrink-0 items-center gap-2 rounded-full px-3.5 text-sm font-medium text-muted data-[state=active]:bg-cyan/10 data-[state=active]:text-cyan"
            >
              <Icon className="h-4 w-4" aria-hidden />
              {label}
            </Tabs.Trigger>
          ))}
        </Tabs.List>

        {mismatch && (
          <div role="status" className="mx-5 mt-4 flex items-center justify-between gap-3 rounded-xl border border-amber/40 bg-amber/10 px-4 py-2.5 text-sm sm:mx-8">
            <span>
              Connected with <strong className="font-mono">{shortAddress(address)}</strong>, not the address you typed (
              <span className="font-mono">{shortAddress(typedAddress as `0x${string}`)}</span>). Kascade uses the connected wallet.
            </span>
            <button type="button" onClick={dismissMismatch} className="shrink-0 rounded-md px-2 py-1 text-xs font-semibold text-muted hover:bg-surface-2 hover:text-fg">
              Dismiss
            </button>
          </div>
        )}

        <main id="main" className="grid flex-1 gap-6 px-5 py-6 sm:px-8 xl:grid-cols-[minmax(0,1fr)_360px]">
          <div className="min-w-0 space-y-6">
            <Tabs.Content value="graph" className="space-y-6">
              <Hero onCreate={() => setTab("create")} onBounties={() => setTab("bounties")} />
              <StatsStrip ecosystem={eco} />
              {ecosystem.isError ? (
                <Card>
                  <CardContent className="pt-4 text-sm" role="alert">
                    Could not read the chain: {ecosystem.error.message.split("\n")[0]}. Is Anvil running?
                  </CardContent>
                </Card>
              ) : (
                <>
                  <EcosystemGraph
                    ecosystem={eco}
                    selection={selection}
                    pulses={pulses}
                    onSelect={setSelected}
                    playback={player.state}
                    onReplay={player.replay}
                    onDismissCascade={player.dismiss}
                  />
                  <GraphTable ecosystem={eco} onSelect={openPanel} />
                </>
              )}
            </Tabs.Content>

            <Tabs.Content value="create">
              <CommitmentBuilder
                projects={eco?.projects ?? []}
                commitments={eco?.commitments ?? []}
                maintainedProjects={viewer.maintainedProjects}
                dependenciesOf={dependenciesOf}
                conditionAddress={deployment.releaseSeverityCondition}
                busy={builderBusy}
                onSubmit={async (params, value) => {
                  setBuilderBusy(true);
                  try {
                    await tx.run("Create commitment", { ...engine, functionName: "createCommitment", args: [params], value });
                    setTab("graph");
                  } catch {
                    // shown in the toast
                  } finally {
                    setBuilderBusy(false);
                  }
                }}
              />
            </Tabs.Content>

            <Tabs.Content value="bounties">
              <BountyBoard ecosystem={eco} activity={activity.data} viewer={viewer} />
            </Tabs.Content>

            <Tabs.Content value="activity">
              <ActivityFeed entries={activity.data} />
            </Tabs.Content>
          </div>

          <aside className="panel h-fit p-5 xl:sticky xl:top-[88px]" aria-label="Tools">
            <BlastRadiusPanel
              ecosystem={eco}
              onAffectedChange={onAffected}
              onPlay={(cascade) => {
                setTab("graph");
                player.play(cascade);
              }}
            />
            {deployment.demoMode && <DemoPanel />}
            {tab !== "activity" && <ActivityFeed entries={activity.data} limit={6} compact />}
          </aside>
        </main>
      </div>

      <DetailPanel nodeId={panelNode} ecosystem={eco} viewer={viewer} onClose={() => setPanelNode(undefined)} />
      <TxToasts />
    </Tabs.Root>
  );
}
