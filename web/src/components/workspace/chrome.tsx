import { ConnectButton } from "@rainbow-me/rainbowkit";
import * as Tabs from "@radix-ui/react-tabs";
import { LogOut } from "lucide-react";
import { useDisconnect } from "wagmi";
import { AccountSwitcher } from "@/components/AccountSwitcher";
import { ThemeToggle } from "@/components/ThemeToggle";
import { useDeployment } from "@/hooks/deployment";
import { PAGE_TITLE, TABS, type Tab } from "./nav";

/** Bottom of the sidebar: which chain this is, and sign out. */
export function SidebarFooter() {
  const { demoMode, chainId } = useDeployment();
  const { disconnect } = useDisconnect();
  return (
    <div className="space-y-2">
      {demoMode && (
        <p className="rounded-lg bg-surface-2 px-3 py-2 text-xs text-muted">
          <span className="font-semibold text-fg">Local demo</span> on chain {chainId}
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
  );
}

/** Sticky top bar: the page title, the demo persona switcher, the wallet and the theme toggle. */
export function WorkspaceHeader({ tab }: { tab: Tab }) {
  const { demoMode } = useDeployment();
  return (
    <header className="sticky top-0 z-20 flex min-h-16 flex-wrap items-center justify-between gap-3 border-b border-line bg-bg/85 px-5 py-2 backdrop-blur sm:px-8">
      <h1 className="font-sans text-xs font-semibold uppercase tracking-[0.14em] text-muted">
        <span className="sr-only">Kascade: </span>
        {PAGE_TITLE[tab]}
      </h1>
      <div className="flex flex-wrap items-center gap-2.5">
        {demoMode && <AccountSwitcher />}
        <ConnectButton showBalance={false} chainStatus="icon" accountStatus="address" />
        <ThemeToggle />
      </div>
    </header>
  );
}

/** Phones have no sidebar: the same sections as a scrolling strip of tabs. */
export function MobileTabs() {
  return (
    // A navigation landmark, like the sidebar it replaces on small screens.
    <nav aria-label="Sections" className="md:hidden">
      <Tabs.List aria-label="Sections" className="flex gap-1 overflow-x-auto border-b border-line px-4 py-2">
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
    </nav>
  );
}

/** Lets keyboard users jump past the navigation straight to the main content. */
export function SkipLink() {
  return (
    <a
      href="#main"
      className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[70] focus:rounded-lg focus:bg-cyan focus:px-4 focus:py-2 focus:text-bg"
    >
      Skip to content
    </a>
  );
}
