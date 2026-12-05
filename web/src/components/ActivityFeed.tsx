import { Check, Copy, ExternalLink } from "lucide-react";
import { useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle, Section } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import type { ActivityEntry } from "@/hooks/activity";
import { useDeployment } from "@/hooks/deployment";
import { HIDDEN_EVENTS, describeEvent } from "@/lib/describe";
import { explorerTxUrl, relativeTime, shortAddress, shortHash } from "@/lib/format";
import { cn } from "@/lib/utils";

function TxLink({ hash }: { hash: `0x${string}` }) {
  const { explorerUrl } = useDeployment();
  const [copied, setCopied] = useState(false);
  const url = explorerTxUrl(explorerUrl, hash);
  if (url) {
    return (
      <a
        href={url}
        target="_blank"
        rel="noreferrer noopener"
        className="inline-flex items-center gap-1 font-mono text-xs text-cyan underline underline-offset-2"
      >
        {shortHash(hash)} <ExternalLink className="h-3 w-3" aria-hidden />{" "}
        <span className="sr-only">view transaction on the block explorer</span>
      </a>
    );
  }
  // A local chain has no explorer, so offer the hash itself to copy.
  return (
    <button
      type="button"
      className="inline-flex items-center gap-1 rounded font-mono text-xs text-muted hover:text-fg"
      onClick={() => {
        void navigator.clipboard?.writeText(hash).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        });
      }}
      title={`Copy ${hash}`}
    >
      {/* Visible text stays part of the accessible name (WCAG 2.5.3). */}
      <span className="sr-only">Copy transaction hash </span>
      {shortHash(hash)}{" "}
      {copied ? <Check className="h-3 w-3 text-ok" aria-hidden /> : <Copy className="h-3 w-3" aria-hidden />}
      {copied && <span className="sr-only">, copied</span>}
    </button>
  );
}

/** Re-renders every few seconds so "5 seconds ago" stays honest. */
function useNow(intervalMs = 5_000): number {
  const [now, setNow] = useState(() => Date.now() / 1000);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now() / 1000), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

const TONE_TEXT = {
  neutral: "text-muted",
  cyan: "text-cyan",
  amber: "text-amber",
  ok: "text-ok",
  bad: "text-bad",
  violet: "text-violet",
} as const;

/** The activity feed: every contract event in plain English, newest first (compact in the side column). */
export function ActivityFeed({
  entries,
  limit = 40,
  compact = false,
}: {
  entries: ActivityEntry[] | undefined;
  limit?: number;
  compact?: boolean;
}) {
  const now = useNow();
  const { accounts } = useDeployment();
  const label = (address: `0x${string}`) =>
    accounts.find((a) => a.address.toLowerCase() === address.toLowerCase())?.label ?? shortAddress(address);
  const visible = (entries ?? []).filter((e) => !HIDDEN_EVENTS.has(e.name)).slice(0, limit);

  const body =
    entries === undefined ? (
      <div className="space-y-2">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-10" />
        ))}
      </div>
    ) : visible.length === 0 ? (
      <p className="text-sm text-muted">Nothing has happened yet. Events appear here as the contracts emit them.</p>
    ) : (
      <ol className="divide-y divide-line/60" aria-label="Contract events, newest first">
        {visible.map((entry) => {
          const d = describeEvent(entry, label);
          if (!d) return null;
          const Icon = d.icon;
          return (
            <li key={entry.id} className={cn("flex items-start gap-3 py-2.5 text-sm", entry.seenAt && "bg-cyan/5")}>
              <Icon className={cn("mt-0.5 h-4 w-4 shrink-0", TONE_TEXT[d.tone])} aria-hidden />
              <span className="sr-only">{entry.name}: </span>
              <div className="min-w-0 flex-1">
                <p>{d.text}</p>
                <p className="mt-0.5 flex flex-wrap items-center gap-x-3 text-xs text-muted">
                  <time dateTime={new Date(entry.timestamp * 1000).toISOString()}>
                    {relativeTime(entry.timestamp, now)}
                  </time>
                  <TxLink hash={entry.txHash} />
                </p>
              </div>
            </li>
          );
        })}
      </ol>
    );

  return compact ? (
    <Section title="Live activity">{body}</Section>
  ) : (
    <Card>
      <CardHeader>
        <CardTitle>Live activity</CardTitle>
      </CardHeader>
      <CardContent>{body}</CardContent>
    </Card>
  );
}
