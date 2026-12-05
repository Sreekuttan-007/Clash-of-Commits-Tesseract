import { ActivityFeed } from "@/components/ActivityFeed";
import { BlastRadiusPanel } from "@/components/BlastRadiusPanel";
import { DemoPanel } from "@/components/DemoPanel";
import { GuidedDemo } from "@/components/guide/GuidedDemo";
import type { ActivityEntry } from "@/hooks/activity";
import type { CascadePlayer } from "@/hooks/cascadePlayer";
import type { Cascade } from "@/lib/cascade";
import type { Ecosystem } from "@/lib/domain";

interface ToolsAsideProps {
  ecosystem: Ecosystem | undefined;
  activity: ActivityEntry[] | undefined;
  /** Local demo: shows the guided demo and the demo control panel. */
  demoMode: boolean;
  /** Hides the compact activity feed when the full one is already on screen. */
  showActivity: boolean;
  player: CascadePlayer;
  onAffectedChange: (commitments: Set<number>, projects: Set<string>) => void;
  onShowGraph: () => void;
}

/** The right-hand column: guided demo, blast radius, demo controls and recent activity. */
export function ToolsAside({
  ecosystem,
  activity,
  demoMode,
  showActivity,
  player,
  onAffectedChange,
  onShowGraph,
}: ToolsAsideProps) {
  const playOnGraph = (cascade: Cascade) => {
    onShowGraph();
    player.play(cascade);
  };
  return (
    <aside className="panel h-fit p-5 xl:sticky xl:top-[88px]" aria-label="Tools">
      {demoMode && (
        <GuidedDemo
          ecosystem={ecosystem}
          activity={activity}
          onPlay={player.play}
          onShowGraph={onShowGraph}
          onReset={player.dismiss}
        />
      )}
      <BlastRadiusPanel ecosystem={ecosystem} onAffectedChange={onAffectedChange} onPlay={playOnGraph} />
      {demoMode && <DemoPanel />}
      {showActivity && <ActivityFeed entries={activity} limit={6} compact />}
    </aside>
  );
}
