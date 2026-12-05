import { Check, GitPullRequest, Undo2, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form";
import { useContracts } from "@/hooks/deployment";
import { useTx } from "@/hooks/tx";
import { type Commitment, Status, isLive } from "@/lib/domain";
import { isHttpUrl, rememberPr } from "@/lib/pr";
import type { useViewer } from "@/hooks/viewer";

/** The actions the connected account may take on one commitment. Every button maps to one contract call. */
export function CommitmentActions({ commitment: c, viewer }: { commitment: Commitment; viewer: ReturnType<typeof useViewer> }) {
  const { engine, approval } = useContracts();
  const tx = useTx();
  const [prUrl, setPrUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const expired = c.expiry * 1000 <= Date.now();

  const send = async (label: string, request: Parameters<typeof tx.run>[1]) => {
    setBusy(true);
    try {
      await tx.run(label, request);
    } catch {
      // the failure is already shown in the toast and announced
    } finally {
      setBusy(false);
    }
  };

  const buttons = [];

  if (c.status === Status.PendingApproval && viewer.canApproveSubscription(c)) {
    buttons.push(
      <Button key="sub" size="sm" variant="primary" disabled={busy} onClick={() => void send(`Approve subscription #${c.id}`, { ...engine, functionName: "approveSubscriber", args: [BigInt(c.id)] })}>
        <Check className="h-4 w-4" aria-hidden /> Approve subscription
      </Button>,
    );
  }

  if (c.status === Status.Triggered && !expired) {
    buttons.push(
      <form
        key="pr"
        className="flex w-full gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (isHttpUrl(prUrl)) void send(`Submit PR for #${c.id}`, { ...engine, functionName: "submitFix", args: [BigInt(c.id), rememberPr(prUrl)] });
        }}
      >
        <Input aria-label={`Pull request URL for commitment ${c.id}`} placeholder="https://github.com/acme/project-b/pull/7" value={prUrl} onChange={(e) => setPrUrl(e.target.value)} />
        <Button type="submit" size="sm" variant="amber" disabled={busy || !isHttpUrl(prUrl)}>
          <GitPullRequest className="h-4 w-4" aria-hidden /> Submit PR
        </Button>
      </form>,
    );
  }

  if (c.status === Status.Submitted) {
    if (viewer.canApprove(c)) {
      const own = viewer.isClaimant(c);
      buttons.push(
        <Button key="approve" size="sm" variant="primary" disabled={busy || own} title={own ? "You cannot approve your own fix" : undefined} onClick={() => void send(`Approve fix for #${c.id}`, { ...approval, functionName: "approve", args: [BigInt(c.id)] })}>
          <Check className="h-4 w-4" aria-hidden /> Approve
        </Button>,
        <Button key="reject" size="sm" variant="danger" disabled={busy} onClick={() => void send(`Reject fix for #${c.id}`, { ...engine, functionName: "rejectFix", args: [BigInt(c.id)] })}>
          <X className="h-4 w-4" aria-hidden /> Reject
        </Button>,
      );
    } else {
      buttons.push(
        <p key="wait" className="text-sm text-muted">
          Waiting for a maintainer of {viewer.approverOf(c)?.name ?? "the approving project"} to review.
        </p>,
      );
    }
  }

  if (viewer.isFunder(c) && (c.status === Status.PendingApproval || c.status === Status.Open)) {
    buttons.push(
      <Button key="cancel" size="sm" variant="ghost" disabled={busy} onClick={() => void send(`Cancel #${c.id}`, { ...engine, functionName: "cancel", args: [BigInt(c.id)] })}>
        <Undo2 className="h-4 w-4" aria-hidden /> Cancel and refund
      </Button>,
    );
  }
  if (viewer.isFunder(c) && isLive(c.status) && expired) {
    buttons.push(
      <Button key="refund" size="sm" variant="ghost" disabled={busy} onClick={() => void send(`Refund #${c.id}`, { ...engine, functionName: "refund", args: [BigInt(c.id)] })}>
        <Undo2 className="h-4 w-4" aria-hidden /> Refund after expiry
      </Button>,
    );
  }

  return buttons.length === 0 ? null : <div className="flex flex-wrap items-center gap-2">{buttons}</div>;
}
