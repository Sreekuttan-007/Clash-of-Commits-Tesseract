import * as Tabs from "@radix-ui/react-tabs";
import { PanelLeftClose, PanelLeftOpen, type LucideIcon } from "lucide-react";
import { useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/** One sidebar entry: the tab it opens, its label and icon. */
export interface NavItem {
  value: string;
  label: string;
  icon: LucideIcon;
}

/** A titled group of sidebar entries. */
export interface NavGroup {
  title: string;
  items: readonly NavItem[];
}

const STORAGE_KEY = "kascade:sidebar";
const EXPANDED = 248;
const COLLAPSED = 76;

function storedCollapsed(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === "collapsed";
  } catch {
    return false;
  }
}

/** Labels fade with the sidebar; screen readers keep them (handled per element where needed). */
const fadeIn = (open: boolean) => (open ? "opacity-100" : "opacity-0");

/**
 * Collapse state, remembered across visits, plus a temporary "peek" that expands a collapsed
 * sidebar while the pointer or keyboard focus is inside it.
 */
function useSidebarState() {
  const [collapsed, setCollapsed] = useState(storedCollapsed);
  const [peek, setPeek] = useState(false);
  const toggle = () => {
    const next = !collapsed;
    setCollapsed(next);
    setPeek(false);
    try {
      localStorage.setItem(STORAGE_KEY, next ? "collapsed" : "expanded");
    } catch {
      // the choice just will not persist
    }
  };
  const startPeek = () => collapsed && setPeek(true);
  const endPeek = () => setPeek(false);
  return { collapsed, peek, open: !collapsed || peek, toggle, startPeek, endPeek };
}

function Brand({ open }: { open: boolean }) {
  return (
    <div className="flex h-16 shrink-0 items-center gap-3 border-b border-line px-5">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-cyan text-bg shadow-sm">
        <svg viewBox="0 0 32 32" className="h-5 w-5" aria-hidden>
          <path d="M7 8h6v6H7zM13 14h6v6h-6zM19 20h6v5h-6z" fill="currentColor" />
        </svg>
      </span>
      <span className={cn("font-display text-lg font-semibold tracking-tight transition-opacity", fadeIn(open))}>
        Kascade
      </span>
    </div>
  );
}

function NavGroups({ groups, open }: { groups: readonly NavGroup[]; open: boolean }) {
  return (
    <Tabs.List
      aria-label="Sections"
      className="flex flex-1 flex-col gap-0.5 overflow-y-auto overflow-x-hidden px-3 py-4"
    >
      {groups.map((group, index) => (
        <div key={group.title} className={cn(index > 0 && "mt-5")}>
          <p
            className={cn(
              "mb-1.5 h-4 px-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted transition-opacity",
              fadeIn(open),
            )}
            aria-hidden
          >
            {group.title}
          </p>
          {group.items.map(({ value, label, icon: Icon }) => (
            <Tabs.Trigger
              key={value}
              value={value}
              title={open ? undefined : label}
              className={cn(
                "group relative flex h-10 w-full items-center gap-3 rounded-lg px-3 text-sm font-medium text-fg/80 transition-colors hover:bg-surface-2 hover:text-fg",
                "data-[state=active]:bg-cyan/10 data-[state=active]:text-cyan",
              )}
            >
              <span
                aria-hidden
                className="absolute -left-3 top-1.5 bottom-1.5 w-[3px] rounded-r-full bg-cyan opacity-0 group-data-[state=active]:opacity-100"
              />
              <Icon className="h-[18px] w-[18px] shrink-0" aria-hidden />
              {/* Kept in the accessibility tree when collapsed, so the tab keeps its name. */}
              <span className={cn("whitespace-nowrap transition-opacity", open ? "opacity-100" : "sr-only")}>
                {label}
              </span>
            </Tabs.Trigger>
          ))}
        </div>
      ))}
    </Tabs.List>
  );
}

function CollapseButton({ collapsed, open, onToggle }: { collapsed: boolean; open: boolean; onToggle: () => void }) {
  const Icon = collapsed ? PanelLeftOpen : PanelLeftClose;
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
      aria-pressed={collapsed}
      className="flex h-8 w-full items-center gap-2 rounded-lg px-3 text-xs font-medium text-muted transition-colors hover:bg-surface-2 hover:text-fg"
    >
      <Icon className="h-4 w-4 shrink-0" aria-hidden />
      <span className={cn("whitespace-nowrap", open ? "" : "sr-only")}>
        {collapsed ? "Keep sidebar open" : "Collapse"}
      </span>
    </button>
  );
}

/**
 * Left navigation. Expanded by default; collapsing leaves icons only, and hovering or focusing it
 * expands it again over the page without moving the content. The choice is remembered.
 * The triggers are Radix tabs, so they must sit inside the app's `Tabs.Root`.
 */
export function Sidebar({ groups, footer }: { groups: readonly NavGroup[]; footer?: ReactNode }) {
  const { collapsed, peek, open, toggle, startPeek, endPeek } = useSidebarState();
  return (
    // The outer box holds the layout width; the inner panel can grow past it while peeking.
    <aside
      className="sticky top-0 z-30 hidden h-screen shrink-0 transition-[width] duration-200 md:block"
      style={{ width: collapsed ? COLLAPSED : EXPANDED }}
    >
      <div
        className={cn(
          "absolute inset-y-0 left-0 flex flex-col overflow-hidden border-r border-line bg-surface transition-[width,box-shadow] duration-200",
          collapsed && peek && "shadow-[8px_0_32px_-12px_rgb(0_0_0/0.25)]",
        )}
        style={{ width: open ? EXPANDED : COLLAPSED }}
        onMouseEnter={startPeek}
        onMouseLeave={endPeek}
        onFocus={startPeek}
        onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && endPeek()}
      >
        <Brand open={open} />
        <NavGroups groups={groups} open={open} />
        <div className="shrink-0 border-t border-line p-3">
          {footer && (
            <div
              className={cn(
                "mb-2 transition-opacity",
                open ? "opacity-100" : "pointer-events-none h-0 overflow-hidden opacity-0",
              )}
            >
              {footer}
            </div>
          )}
          <CollapseButton collapsed={collapsed} open={open} onToggle={toggle} />
        </div>
      </div>
    </aside>
  );
}
