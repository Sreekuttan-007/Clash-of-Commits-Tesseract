import { useCallback, useMemo, useState } from "react";
import type { GraphSelection } from "@/lib/graph";

const NO_IDS: ReadonlySet<never> = new Set();

/**
 * What the graph highlights: the selected node, what a Blast Radius preview would touch, and the
 * node whose side panel is open. The panel opens from the table only; a graph click just shows
 * the explainer bubble.
 */
export function useGraphSelection() {
  const [selected, setSelected] = useState<string | undefined>();
  const [panelNode, setPanelNode] = useState<string | undefined>();
  const [affected, setAffected] = useState<{ commitments: ReadonlySet<number>; projects: ReadonlySet<string> }>({
    commitments: NO_IDS,
    projects: NO_IDS,
  });

  const openPanel = useCallback((nodeId: string) => {
    setSelected(nodeId);
    setPanelNode(nodeId);
  }, []);
  const closePanel = useCallback(() => setPanelNode(undefined), []);
  const onAffected = useCallback(
    (commitments: Set<number>, projects: Set<string>) => setAffected({ commitments, projects }),
    [],
  );
  const selection: GraphSelection = useMemo(
    () => ({ node: selected, affectedCommitments: affected.commitments, affectedProjects: affected.projects }),
    [selected, affected],
  );

  return { selection, setSelected, panelNode, openPanel, closePanel, onAffected };
}
