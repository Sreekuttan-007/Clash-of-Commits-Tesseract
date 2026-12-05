import { Activity, GitBranch, Hammer, ListChecks } from "lucide-react";
import type { NavGroup } from "@/components/Sidebar";

/** The workspace sections, grouped as they appear in the sidebar. */
export const NAV: readonly NavGroup[] = [
  {
    title: "Workspace",
    items: [
      { value: "graph", label: "Ecosystem", icon: GitBranch },
      { value: "activity", label: "Activity", icon: Activity },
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

export const TABS = NAV.flatMap((g) => g.items);

/** The workspace's tabs, one per sidebar entry. */
export type Tab = "graph" | "activity" | "create" | "bounties";

export const PAGE_TITLE: Record<Tab, string> = {
  graph: "Ecosystem",
  activity: "Activity",
  create: "Create commitment",
  bounties: "Bounty board",
};
