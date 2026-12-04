import { CheckCircle2, Loader2, X, XCircle } from "lucide-react";
import { useTx } from "@/hooks/tx";
import { shortHash } from "@/lib/format";
import { cn } from "@/lib/utils";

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
              tx.state === "failed" ? "border-bad/60" : tx.state === "confirmed" ? "border-ok/50" : "border-amber/50",
            )}
          >
            {tx.state === "confirmed" ? (
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-ok" aria-hidden />
            ) : tx.state === "failed" ? (
              <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-bad" aria-hidden />
            ) : (
              <Loader2 className="mt-0.5 h-5 w-5 shrink-0 animate-spin text-muted" aria-hidden />
            )}
            <div className="min-w-0 flex-1 text-sm">
              <p className="font-medium">{tx.label}</p>
              <p className="text-muted">
                {tx.state === "signing" && "Confirm in your wallet…"}
                {tx.state === "pending" && `Pending ${tx.hash ? shortHash(tx.hash) : ""}`}
                {tx.state === "confirmed" && "Confirmed"}
                {tx.state === "failed" && (tx.error ?? "Failed")}
              </p>
            </div>
            <button type="button" onClick={() => dismiss(tx.id)} className="rounded p-1 text-muted hover:text-fg" aria-label={`Dismiss: ${tx.label}`}>
              <X className="h-4 w-4" aria-hidden />
            </button>
          </div>
        ))}
      </div>
    </>
  );
}
