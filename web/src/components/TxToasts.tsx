import { CheckCircle2, Loader2, X, XCircle } from "lucide-react";
import { useTx, type TxRecord, type TxState } from "@/hooks/tx";
import { shortHash } from "@/lib/format";
import { cn } from "@/lib/utils";

/** Border colour per state: amber while in flight, green when confirmed, red when failed. */
const BORDER: Record<TxState, string> = {
  signing: "border-amber/50",
  pending: "border-amber/50",
  confirmed: "border-ok/50",
  failed: "border-bad/60",
};

const ICON_CLASS = "mt-0.5 h-5 w-5 shrink-0";

function StateIcon({ state }: { state: TxState }) {
  if (state === "confirmed") return <CheckCircle2 className={cn(ICON_CLASS, "text-ok")} aria-hidden />;
  if (state === "failed") return <XCircle className={cn(ICON_CLASS, "text-bad")} aria-hidden />;
  return <Loader2 className={cn(ICON_CLASS, "animate-spin text-muted")} aria-hidden />;
}

/** The second line of a toast: what the person should know about this transaction now. */
function stateMessage(tx: TxRecord): string {
  switch (tx.state) {
    case "signing":
      return "Confirm in your wallet…";
    case "pending":
      return `Pending ${tx.hash ? shortHash(tx.hash) : ""}`;
    case "confirmed":
      return "Confirmed";
    case "failed":
      return tx.error ?? "Failed";
  }
}

/**
 * Transaction lifecycle for sighted users (toasts) and screen reader users (a polite live
 * region that speaks every state change).
 */
export function TxToasts() {
  const { txs, announcement, dismiss } = useTx();
  return (
    <>
      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only" data-testid="tx-live-region">
        {announcement}
      </div>
      <div className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-[min(92vw,22rem)] flex-col gap-2">
        {txs.map((tx) => (
          <div
            key={tx.id}
            className={cn(
              "pointer-events-auto flex items-start gap-3 rounded-md border bg-surface p-3 shadow-lg shadow-black/40",
              BORDER[tx.state],
            )}
          >
            <StateIcon state={tx.state} />
            <div className="min-w-0 flex-1 text-sm">
              <p className="font-medium">{tx.label}</p>
              <p className="text-muted">{stateMessage(tx)}</p>
            </div>
            <button
              type="button"
              onClick={() => dismiss(tx.id)}
              className="rounded p-1 text-muted hover:text-fg"
              aria-label={`Dismiss: ${tx.label}`}
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
          </div>
        ))}
      </div>
    </>
  );
}
