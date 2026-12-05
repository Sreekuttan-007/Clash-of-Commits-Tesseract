import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { Address } from "viem";
import { useContracts, useDeployment } from "@/hooks/deployment";
import { useTx } from "@/hooks/tx";
import type { DemoAction, DemoStep, Persona } from "@/lib/demoScript";
import { rememberPr } from "@/lib/pr";
import { resetDemo, simulateWebhook } from "@/lib/relayer";
import { devWalletControl } from "@/wallet/devWallet";

/** The deployment has no demo account for a step's persona, so nothing was sent. */
class MissingPersona extends Error {}

interface RunnerHooks {
  /** Plays the blast radius dry run on the graph. False when there is nothing to play. */
  playPreview: () => boolean;
  /** Called before each step runs, e.g. to bring the graph into view. */
  beforeRun?: () => void;
  /** Called after a reset, e.g. to clear a cascade still on screen. */
  afterReset?: () => void;
}

type Contracts = ReturnType<typeof useContracts>;
type TransactionAction = Extract<DemoAction, { kind: "submitFix" | "approveFix" | "withdraw" }>;

const isTransaction = (action: DemoAction): action is TransactionAction =>
  action.kind === "submitFix" || action.kind === "approveFix" || action.kind === "withdraw";

/** The contract call a transaction step makes. */
function requestFor(action: TransactionAction, { engine, approval, vault }: Contracts) {
  switch (action.kind) {
    case "submitFix":
      return {
        ...engine,
        functionName: "submitFix",
        args: [BigInt(action.commitmentId), rememberPr(action.prUrl)],
      } as const;
    case "approveFix":
      return { ...approval, functionName: "approve", args: [BigInt(action.commitmentId)] } as const;
    case "withdraw":
      return { ...vault, functionName: "withdraw" } as const;
  }
}

/** Switches the demo wallet to a persona and returns its address for the transaction. */
function actAs(accounts: readonly { label: string; address: Address }[], persona: Persona): Address {
  const account = accounts.find((a) => a.label === persona)?.address;
  if (!account) throw new MissingPersona(`No demo account named "${persona}".`);
  devWalletControl.select(account);
  return account;
}

/** Steps with no chain trace are ticked in the UI; this set records them. */
function useAcknowledged() {
  const [acknowledged, setAcknowledged] = useState<ReadonlySet<string>>(new Set());
  const acknowledge = (id: string) => setAcknowledged((all) => new Set(all).add(id));
  const forget = () => setAcknowledged(new Set());
  return { acknowledged, acknowledge, forget };
}

/** Rolls the chain back, then `onReset` and a refetch of everything; failures are announced. */
function useDemoReset(relayerUrl: string, onReset: () => void) {
  const tx = useTx();
  const queryClient = useQueryClient();
  return async (): Promise<void> => {
    try {
      await resetDemo(relayerUrl);
    } catch (error) {
      tx.notify(error instanceof Error ? error.message : "The demo could not be reset.");
      return;
    }
    onReset();
    await queryClient.invalidateQueries();
    tx.notify("Demo reset to the freshly seeded ecosystem.");
  };
}

/**
 * Performs guided-demo steps for real: switches the demo wallet to the step's persona, then sends
 * the webhook or transaction. Nothing is faked: the chain decides whether each step happened.
 */
export function useDemoRunner({ playPreview, beforeRun, afterReset }: RunnerHooks) {
  const { accounts, relayerUrl } = useDeployment();
  const contracts = useContracts();
  const tx = useTx();
  const [running, setRunning] = useState<string | undefined>();
  const { acknowledged, acknowledge, forget } = useAcknowledged();
  const reset = useDemoReset(relayerUrl, () => {
    forget();
    afterReset?.();
  });

  const perform = async ({ id, title, action }: DemoStep): Promise<void> => {
    if (isTransaction(action)) {
      await tx.run(title, requestFor(action, contracts), { account: actAs(accounts, action.persona) });
    } else if (action.kind === "webhook") {
      await simulateWebhook(relayerUrl, action.event);
      tx.notify(`Sent a signed ${action.event === "release" ? "release" : "security advisory"} webhook for lib-a.`);
    } else if (action.kind === "acknowledge" || playPreview()) {
      acknowledge(id);
    }
  };

  const run = async (step: DemoStep): Promise<void> => {
    setRunning(step.id);
    beforeRun?.();
    try {
      await perform(step);
    } catch (error) {
      // Transactions already report failures in a toast; webhook and persona errors are announced here.
      if (step.action.kind === "webhook" || error instanceof MissingPersona)
        tx.notify(error instanceof Error ? error.message : "That step failed.");
    } finally {
      setRunning(undefined);
    }
  };

  return { run, reset, running, acknowledged };
}
