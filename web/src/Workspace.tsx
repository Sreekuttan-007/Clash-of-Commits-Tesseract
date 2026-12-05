import * as Tabs from "@radix-ui/react-tabs";
import { useCallback, useMemo, useState } from "react";
import { ActivityFeed } from "@/components/ActivityFeed";
import { BlastRadiusPanel } from "@/components/BlastRadiusPanel";
import { BountyBoard } from "@/components/BountyBoard";
import { DemoPanel } from "@/components/DemoPanel";
import { DetailPanel } from "@/components/DetailPanel";
import { GuidedDemo } from "@/components/guide/GuidedDemo";
import { EcosystemGraph } from "@/components/graph/EcosystemGraph";
import { GraphTable } from "@/components/GraphTable";
import { Hero } from "@/components/Hero";
import { Sidebar } from "@/components/Sidebar";
import { StatsStrip } from "@/components/StatsStrip";
import { TxToasts } from "@/components/TxToasts";
import { Card, CardContent } from "@/components/ui/card";
import { WalletMismatch } from "@/components/WalletMismatch";
import { MobileTabs, SidebarFooter, SkipLink, WorkspaceHeader } from "@/components/workspace/chrome";
import { CreateTab } from "@/components/workspace/CreateTab";
import { NAV, type Tab } from "@/components/workspace/nav";
import { useActivity, useLiveRefresh } from "@/hooks/activity";
import { useCascadePlayer } from "@/hooks/cascadePlayer";
import { useDeployment } from "@/hooks/deployment";
import { useEcosystem } from "@/hooks/ecosystem";
import { useLiveCascade } from "@/hooks/useLiveCascade";
import { useRecentPulses } from "@/hooks/useRecentPulses";
import { useViewer } from "@/hooks/viewer";
import type { GraphSelection } from "@/lib/graph";

const NO_IDS: ReadonlySet<never> = new Set();

/** The signed-in workspace. Loaded only after sign-in, so the sign-in page stays light. */
export default function Workspace() {
  const { demoMode } = useDeployment();
  const ecosystem = useEcosystem();
  const activity = useActivity();
  const viewer = useViewer(ecosystem.data);
  useLiveRefresh();
  const eco = ecosystem.data;

  const [tab, setTab] = useState<Tab>("graph");
  const [selected, setSelected] = useState<string | undefined>();
  // The side panel opens from the table only; a graph click just shows the explainer bubble.
  const [panelNode, setPanelNode] = useState<string | undefined>();
  const openPanel = useCallback((nodeId: string) => {
    setSelected(nodeId);
    setPanelNode(nodeId);
  }, []);

  // What the Blast Radius preview would touch, highlighted on the graph.
  const [affected, setAffected] = useState<{ commitments: ReadonlySet<number>; projects: ReadonlySet<string> }>({
    commitments: NO_IDS,
    projects: NO_IDS,
  });
  const onAffected = useCallback(
    (commitments: Set<number>, projects: Set<string>) => setAffected({ commitments, projects }),
    [],
  );
  const selection: GraphSelection = useMemo(
    () => ({ node: selected, affectedCommitments: affected.commitments, affectedProjects: affected.projects }),
    [selected, affected],
  );

  // Cascades: a live one plays by itself when its events arrive; the preview plays on request.
  const pulses = useRecentPulses(activity.data);
  const player = useCascadePlayer();
  useLiveCascade(activity.data, ecosystem.data, player.play);

  return (
    <Tabs.Root
      value={tab}
      onValueChange={(value) => setTab(value as Tab)}
      orientation="vertical"
      className="flex min-h-screen"
    >
      <SkipLink />
      <Sidebar groups={NAV} footer={<SidebarFooter />} />

      <div className="flex min-w-0 flex-1 flex-col">
        <WorkspaceHeader tab={tab} />
        <MobileTabs />
        <WalletMismatch />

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
              <CreateTab ecosystem={eco} viewer={viewer} onCreated={() => setTab("graph")} />
            </Tabs.Content>

            <Tabs.Content value="bounties">
              <BountyBoard ecosystem={eco} activity={activity.data} viewer={viewer} />
            </Tabs.Content>

            <Tabs.Content value="activity">
              <ActivityFeed entries={activity.data} />
            </Tabs.Content>
          </div>

          <aside className="panel h-fit p-5 xl:sticky xl:top-[88px]" aria-label="Tools">
            {demoMode && (
              <GuidedDemo
                ecosystem={eco}
                activity={activity.data}
                onPlay={player.play}
                onShowGraph={() => setTab("graph")}
                onReset={player.dismiss}
              />
            )}
            <BlastRadiusPanel
              ecosystem={eco}
              onAffectedChange={onAffected}
              onPlay={(cascade) => {
                setTab("graph");
                player.play(cascade);
              }}
            />
            {demoMode && <DemoPanel />}
            {tab !== "activity" && <ActivityFeed entries={activity.data} limit={6} compact />}
          </aside>
        </main>
      </div>

      <DetailPanel nodeId={panelNode} ecosystem={eco} viewer={viewer} onClose={() => setPanelNode(undefined)} />
      <TxToasts />
    </Tabs.Root>
  );
}
