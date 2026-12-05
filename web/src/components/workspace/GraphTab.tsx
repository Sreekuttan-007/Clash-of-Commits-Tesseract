import { EcosystemGraph } from "@/components/graph/EcosystemGraph";
import { GraphTable } from "@/components/GraphTable";
import { Hero } from "@/components/Hero";
import { StatsStrip } from "@/components/StatsStrip";
import { Card, CardContent } from "@/components/ui/card";
import type { CascadePlayer } from "@/hooks/cascadePlayer";
import type { Ecosystem } from "@/lib/domain";
import type { GraphSelection, Pulse } from "@/lib/graph";

interface GraphTabProps {
  ecosystem: Ecosystem | undefined;
  /** The chain read failed: shown instead of the graph. */
  error: Error | null;
  selection: GraphSelection;
  pulses: readonly Pulse[];
  player: CascadePlayer;
  onSelect: (nodeId: string | undefined) => void;
  onOpenPanel: (nodeId: string) => void;
  onNavigate: (tab: "create" | "bounties") => void;
}

/** The Ecosystem tab: hero, headline numbers, then the graph and its table alternative. */
export function GraphTab({
  ecosystem,
  error,
  selection,
  pulses,
  player,
  onSelect,
  onOpenPanel,
  onNavigate,
}: GraphTabProps) {
  return (
    <>
      <Hero onCreate={() => onNavigate("create")} onBounties={() => onNavigate("bounties")} />
      <StatsStrip ecosystem={ecosystem} />
      {error ? (
        <Card>
          <CardContent className="pt-4 text-sm" role="alert">
            Could not read the chain: {error.message.split("\n")[0]}. Is Anvil running?
          </CardContent>
        </Card>
      ) : (
        <>
          <EcosystemGraph
            ecosystem={ecosystem}
            selection={selection}
            pulses={pulses}
            onSelect={onSelect}
            playback={player.state}
            onReplay={player.replay}
            onDismissCascade={player.dismiss}
          />
          <GraphTable ecosystem={ecosystem} onSelect={onOpenPanel} />
        </>
      )}
    </>
  );
}
