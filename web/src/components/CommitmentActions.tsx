import { Check, GitPullRequest, Undo2, X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form";
import { useContracts } from "@/hooks/deployment";
import { useTx } from "@/hooks/tx";
import type { useViewer } from "@/hooks/viewer";
import { availableActions } from "@/lib/actions";
import type { Commitment } from "@/lib/domain";
import { isHttpUrl, rememberPr } from "@/lib/pr";

type Viewer = ReturnType<typeof useViewer>;
type Request = Parameters<ReturnType<typeof useTx>["run"]>[1];
type Send = (label: string, request: Request) => Promise<void>;

/** Sends one transaction, keeping the buttons disabled while it is in flight. */
function useSend(): { busy: boolean; send: Send } {
  const tx = useTx();
  const [busy, setBusy] = useState(false);
  const send: Send = async (label, request) => {
    setBusy(true);
    try {
      await tx.run(label, request);
    } catch {
      // the failure is already shown in the toast and announced
    } finally {
      setBusy(false);
    }
  };
  return { busy, send };
}

function ActionButton({
  variant,
  disabled,
  title,
  onClick,
  children,
}: {
  variant: "primary" | "danger" | "ghost";
  disabled: boolean;
  title?: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Button size="sm" variant={variant} disabled={disabled} title={title} onClick={onClick}>
      {children}
    </Button>
  );
}

/** The contributor's form: a pull request URL (http or https only), hashed on-chain. */
function SubmitPrForm({ c, busy, send }: { c: Commitment; busy: boolean; send: Send }) {
  const { engine } = useContracts();
  const [prUrl, setPrUrl] = useState("");
  return (
    <form
      className="flex w-full gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (isHttpUrl(prUrl))
          void send(`Submit PR for #${c.id}`, {
            ...engine,
            functionName: "submitFix",
            args: [BigInt(c.id), rememberPr(prUrl)],
          });
      }}
    >
      <Input
        aria-label={`Pull request URL for commitment ${c.id}`}
        placeholder="https://github.com/acme/project-b/pull/7"
        value={prUrl}
        onChange={(e) => setPrUrl(e.target.value)}
      />
      <Button type="submit" size="sm" variant="amber" disabled={busy || !isHttpUrl(prUrl)}>
        <GitPullRequest className="h-4 w-4" aria-hidden /> Submit PR
      </Button>
    </form>
  );
}

/** Approve or reject a submitted fix, or say who is expected to review it. */
function ReviewActions({ c, viewer, busy, send }: { c: Commitment; viewer: Viewer; busy: boolean; send: Send }) {
  const { engine, approval } = useContracts();
  if (!viewer.canApprove(c)) {
    return (
      <p className="text-sm text-muted">
        Waiting for a maintainer of {viewer.approverOf(c)?.name ?? "the approving project"} to review.
      </p>
    );
  }
  const own = viewer.isClaimant(c);
  return (
    <>
      <ActionButton
        variant="primary"
        disabled={busy || own}
        title={own ? "You cannot approve your own fix" : undefined}
        onClick={() =>
          void send(`Approve fix for #${c.id}`, { ...approval, functionName: "approve", args: [BigInt(c.id)] })
        }
      >
        <Check className="h-4 w-4" aria-hidden /> Approve
      </ActionButton>
      <ActionButton
        variant="danger"
        disabled={busy}
        onClick={() =>
          void send(`Reject fix for #${c.id}`, { ...engine, functionName: "rejectFix", args: [BigInt(c.id)] })
        }
      >
        <X className="h-4 w-4" aria-hidden /> Reject
      </ActionButton>
    </>
  );
}

/** The actions the connected account may take on one commitment. Every button maps to one contract call. */
export function CommitmentActions({ commitment: c, viewer }: { commitment: Commitment; viewer: Viewer }) {
  const { engine } = useContracts();
  const { busy, send } = useSend();
  const can = availableActions(c, viewer);
  if (!Object.values(can).some(Boolean)) return null;

  const id = BigInt(c.id);
  return (
    <div className="flex flex-wrap items-center gap-2">
      {can.approveSubscription && (
        <ActionButton
          variant="primary"
          disabled={busy}
          onClick={() =>
            void send(`Approve subscription #${c.id}`, { ...engine, functionName: "approveSubscriber", args: [id] })
          }
        >
          <Check className="h-4 w-4" aria-hidden /> Approve subscription
        </ActionButton>
      )}
      {can.submitPr && <SubmitPrForm c={c} busy={busy} send={send} />}
      {can.review && <ReviewActions c={c} viewer={viewer} busy={busy} send={send} />}
      {can.cancel && (
        <ActionButton
          variant="ghost"
          disabled={busy}
          onClick={() => void send(`Cancel #${c.id}`, { ...engine, functionName: "cancel", args: [id] })}
        >
          <Undo2 className="h-4 w-4" aria-hidden /> Cancel and refund
        </ActionButton>
      )}
      {can.refund && (
        <ActionButton
          variant="ghost"
          disabled={busy}
          onClick={() => void send(`Refund #${c.id}`, { ...engine, functionName: "refund", args: [id] })}
        >
          <Undo2 className="h-4 w-4" aria-hidden /> Refund after expiry
        </ActionButton>
      )}
    </div>
  );
}
