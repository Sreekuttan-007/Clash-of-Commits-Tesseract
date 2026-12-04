import { ConnectButton } from "@rainbow-me/rainbowkit";
import * as Tabs from "@radix-ui/react-tabs";
import { Activity as ActivityIcon, GitBranch, Hammer, ListChecks } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useAccount, useConnect } from "wagmi";
import { AccountSwitcher } from "@/components/AccountSwitcher";
import { ActivityFeed } from "@/components/ActivityFeed";
import { BlastRadiusPanel } from "@/components/BlastRadiusPanel";
import { BountyBoard } from "@/components/BountyBoard";
import { CommitmentBuilder } from "@/components/CommitmentBuilder";
import { DemoPanel } from "@/components/DemoPanel";
import { DetailPanel } from "@/components/DetailPanel";
import { GraphTable } from "@/components/GraphTable";
import { ThemeToggle } from "@/components/ThemeToggle";
import { TxToasts } from "@/components/TxToasts";
import { EcosystemGraph } from "@/components/graph/EcosystemGraph";
import { Card, CardContent } from "@/components/ui/card";
import { recentFires, useActivity, useLiveRefresh } from "@/hooks/activity";
import { useDeployment } from "@/hooks/deployment";
import { useEcosystem } from "@/hooks/ecosystem";
import { useTx } from "@/hooks/tx";
import { useViewer } from "@/hooks/viewer";
import type { GraphSelection } from "@/lib/graph";
import { cn } from "@/lib/utils";
import { useContracts } from "@/hooks/deployment";

const TABS = [
  { value: "graph", label: "Ecosystem", icon: GitBranch },
  { value: "create", label: "Create", icon: Hammer },
  { value: "bounties", label: "Bounty board", icon: ListChecks },
  { value: "activity", label: "Activity", icon: ActivityIcon },
] as const;

const NO_IDS: ReadonlySet<never> = new Set();

export function App() {
  const deployment = useDeployment();
  const { isConnected } = useAccount();
  const { connect, connectors } = useConnect();
  const ecosystem = useEcosystem();
  const activity = useActivity();
  const viewer = useViewer(ecosystem.data);
  const tx = useTx();
  useLiveRefresh();

  const [tab, setTab] = useState<string>("graph");
  const [selected, setSelected] = useState<string | undefined>();
  const [affected, setAffected] = useState<{ commitments: ReadonlySet<number>; projects: ReadonlySet<string> }>({
    commitments: NO_IDS,
    projects: NO_IDS,
  });
  const [builderBusy, setBuilderBusy] = useState(false);

  // In a local demo, connect the Anvil wallet at once so the first screen already works.
  useEffect(() => {
    const dev = connectors.find((c) => c.id === "kascade-dev");
    if (deployment.demoMode && !isConnected && dev) connect({ connector: dev });
  }, [deployment.demoMode, isConnected, connectors, connect]);

  // Re-evaluate the pulse window once a second so finished pulses clear.
  const [, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 1_000);
    return () => clearInterval(id);
  }, []);
  const pulses = recentFires(activity.data);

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

  return (
    <div className="mx-auto min-h-screen max-w-[1400px] px-4 pb-16 sm:px-6">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[70] focus:rounded-lg focus:bg-cyan focus:px-4 focus:py-2 focus:text-bg">
        Skip to content
      </a>

      <header className="flex flex-wrap items-end justify-between gap-4 py-5">
        <div>
          <h1 className="flex items-center gap-2.5 text-2xl font-semibold">
            <svg viewBox="0 0 32 32" className="h-7 w-7" aria-hidden>
              <rect width="32" height="32" rx="8" style={{ fill: "var(--color-surface)", stroke: "var(--color-line)" }} />
              <path d="M8 9h6v6H8zM13 15h6v6h-6zM18 21h6v4h-6z" style={{ fill: "var(--color-cyan)" }} />
              <path d="M14 12h5v3" style={{ stroke: "var(--color-amber)" }} strokeWidth="1.6" fill="none" />
            </svg>
            Kascade
          </h1>
          <p className="mt-1 text-sm text-muted">One release falls, and the funding follows.</p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          {deployment.demoMode && <AccountSwitcher />}
          <ConnectButton showBalance={false} chainStatus="icon" accountStatus="address" />
          <ThemeToggle />
        </div>
      </header>

      <main id="main" className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        <Tabs.Root value={tab} onValueChange={setTab} className="min-w-0">
          <Tabs.List aria-label="Sections" className="mb-4 flex gap-1 overflow-x-auto border-b border-line">
            {TABS.map(({ value, label, icon: Icon }) => (
              <Tabs.Trigger
                key={value}
                value={value}
                className={cn(
                  "-mb-px inline-flex min-h-10 items-center gap-2 whitespace-nowrap border-b-2 border-transparent px-4 text-sm font-medium text-muted transition-colors hover:text-fg",
                  "data-[state=active]:border-cyan data-[state=active]:text-fg",
                )}
              >
                <Icon className="h-4 w-4" aria-hidden />
                {label}
              </Tabs.Trigger>
            ))}
          </Tabs.List>

          <Tabs.Content value="graph" className="space-y-4">
            {ecosystem.isError ? (
              <Card>
                <CardContent className="pt-4 text-sm" role="alert">
                  Could not read the chain: {ecosystem.error.message.split("\n")[0]}. Is Anvil running?
                </CardContent>
              </Card>
            ) : (
              <>
                <EcosystemGraph ecosystem={eco} selection={selection} pulses={pulses} onSelect={setSelected} />
                <GraphTable ecosystem={eco} onSelect={setSelected} />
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
        </Tabs.Root>

        <aside className="h-fit rounded-lg border border-line bg-surface p-5" aria-label="Tools">
          <BlastRadiusPanel ecosystem={eco} onAffectedChange={onAffected} />
          {deployment.demoMode && <DemoPanel />}
          {tab !== "activity" && <ActivityFeed entries={activity.data} limit={6} compact />}
        </aside>
      </main>

      <DetailPanel nodeId={selected} ecosystem={eco} viewer={viewer} onClose={() => setSelected(undefined)} />
      <TxToasts />
    </div>
  );
}
