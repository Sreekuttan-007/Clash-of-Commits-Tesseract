import * as Tabs from "@radix-ui/react-tabs";
import { useState } from "react";
import { ActivityFeed } from "@/components/ActivityFeed";
import { BountyBoard } from "@/components/BountyBoard";
import { DetailPanel } from "@/components/DetailPanel";
import { Sidebar } from "@/components/Sidebar";
import { TxToasts } from "@/components/TxToasts";
import { WalletMismatch } from "@/components/WalletMismatch";
import { MobileTabs, SidebarFooter, SkipLink, WorkspaceHeader } from "@/components/workspace/chrome";
import { CreateTab } from "@/components/workspace/CreateTab";
import { GraphTab } from "@/components/workspace/GraphTab";
import { NAV, type Tab } from "@/components/workspace/nav";
import { ToolsAside } from "@/components/workspace/ToolsAside";
import { type ActivityEntry, useActivity, useLiveRefresh } from "@/hooks/activity";
import { type CascadePlayer, useCascadePlayer } from "@/hooks/cascadePlayer";
import { useDeployment } from "@/hooks/deployment";
import { useEcosystem } from "@/hooks/ecosystem";
import { useGraphSelection } from "@/hooks/useGraphSelection";
import { useLiveCascade } from "@/hooks/useLiveCascade";
import { useRecentPulses } from "@/hooks/useRecentPulses";
import { useViewer } from "@/hooks/viewer";

interface TabPanelsProps {
  ecosystem: ReturnType<typeof useEcosystem>;
  activity: ActivityEntry[] | undefined;
  viewer: ReturnType<typeof useViewer>;
  graph: ReturnType<typeof useGraphSelection>;
  pulses: ReturnType<typeof useRecentPulses>;
  player: CascadePlayer;
  onNavigate: (tab: Tab) => void;
}

/** The four tab panels; Radix shows the one matching the sidebar's selection. */
function TabPanels({ ecosystem, activity, viewer, graph, pulses, player, onNavigate }: TabPanelsProps) {
  const eco = ecosystem.data;
  return (
    <div className="min-w-0 space-y-6">
      <Tabs.Content value="graph" className="space-y-6">
        <GraphTab
          ecosystem={eco}
          error={ecosystem.error}
          selection={graph.selection}
          pulses={pulses}
          player={player}
          onSelect={graph.setSelected}
          onOpenPanel={graph.openPanel}
          onNavigate={onNavigate}
        />
      </Tabs.Content>
      <Tabs.Content value="create">
        <CreateTab ecosystem={eco} viewer={viewer} onCreated={() => onNavigate("graph")} />
      </Tabs.Content>
      <Tabs.Content value="bounties">
        <BountyBoard ecosystem={eco} activity={activity} viewer={viewer} />
      </Tabs.Content>
      <Tabs.Content value="activity">
        <ActivityFeed entries={activity} />
      </Tabs.Content>
    </div>
  );
}

/** The signed-in workspace. Loaded only after sign-in, so the sign-in page stays light. */
export default function Workspace() {
  const { demoMode } = useDeployment();
  const ecosystem = useEcosystem();
  const activity = useActivity();
  const eco = ecosystem.data;
  const viewer = useViewer(eco);
  useLiveRefresh();

  const [tab, setTab] = useState<Tab>("graph");
  const graph = useGraphSelection();
  // Cascades: a live one plays by itself when its events arrive; the preview plays on request.
  const pulses = useRecentPulses(activity.data);
  const player = useCascadePlayer();
  useLiveCascade(activity.data, eco, player.play);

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
          <TabPanels
            ecosystem={ecosystem}
            activity={activity.data}
            viewer={viewer}
            graph={graph}
            pulses={pulses}
            player={player}
            onNavigate={setTab}
          />
          <ToolsAside
            ecosystem={eco}
            activity={activity.data}
            demoMode={demoMode}
            showActivity={tab !== "activity"}
            player={player}
            onAffectedChange={graph.onAffected}
            onShowGraph={() => setTab("graph")}
          />
        </main>
      </div>
      <DetailPanel nodeId={graph.panelNode} ecosystem={eco} viewer={viewer} onClose={graph.closePanel} />
      <TxToasts />
    </Tabs.Root>
  );
}
