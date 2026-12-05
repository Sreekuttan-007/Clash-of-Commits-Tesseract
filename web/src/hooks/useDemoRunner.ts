import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import type { Address } from "viem";
import { useContracts, useDeployment } from "@/hooks/deployment";
import { useTx } from "@/hooks/tx";
import type { DemoStep, Persona } from "@/lib/demoScript";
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

/**
 * Performs guided-demo steps for real: switches the demo wallet to the step's persona, then sends
 * the webhook or transaction. Nothing is faked: the chain decides whether each step happened.
 */
export function useDemoRunner({ playPreview, beforeRun, afterReset }: RunnerHooks) {
  const { accounts, relayerUrl } = useDeployment();
  const { engine, approval, vault } = useContracts();
  const tx = useTx();
  const queryClient = useQueryClient();
  const [running, setRunning] = useState<string | undefined>();
  const [acknowledged, setAcknowledged] = useState<ReadonlySet<string>>(new Set());

  const acknowledge = (id: string) => setAcknowledged((all) => new Set(all).add(id));

  /** Switches the demo wallet to a persona and returns its address for the transaction. */
  const actAs = (persona: Persona): Address => {
    const account = accounts.find((a) => a.label === persona)?.address;
    if (!account) throw new MissingPersona(`No demo account named "${persona}".`);
    devWalletControl.select(account);
    return account;
  };

  const perform = async (step: DemoStep): Promise<void> => {
    const action = step.action;
    switch (action.kind) {
      case "acknowledge":
        return acknowledge(step.id);
      case "preview":
        if (playPreview()) acknowledge(step.id);
        return;
      case "webhook":
        await simulateWebhook(relayerUrl, action.event);
        tx.notify(`Sent a signed ${action.event === "release" ? "release" : "security advisory"} webhook for lib-a.`);
        return;
      case "submitFix": {
        const args = [BigInt(action.commitmentId), rememberPr(action.prUrl)] as const;
        await tx.run(step.title, { ...engine, functionName: "submitFix", args }, { account: actAs(action.persona) });
        return;
      }
      case "approveFix": {
        const args = [BigInt(action.commitmentId)] as const;
        await tx.run(step.title, { ...approval, functionName: "approve", args }, { account: actAs(action.persona) });
        return;
      }
      case "withdraw":
        await tx.run(step.title, { ...vault, functionName: "withdraw" }, { account: actAs(action.persona) });
    }
  };

  const run = async (step: DemoStep): Promise<void> => {
    setRunning(step.id);
    beforeRun?.();
    try {
      await perform(step);
    } catch (error) {
      // Transactions already report failures in a toast; webhook and persona errors are announced here.
      if (step.action.kind === "webhook" || error instanceof MissingPersona) {
        tx.notify(error instanceof Error ? error.message : "That step failed.");
      }
    } finally {
      setRunning(undefined);
    }
  };

  const reset = useCallback(async (): Promise<void> => {
    try {
      await resetDemo(relayerUrl);
    } catch (error) {
      tx.notify(error instanceof Error ? error.message : "The demo could not be reset.");
      return;
    }
    setAcknowledged(new Set());
    afterReset?.();
    await queryClient.invalidateQueries();
    tx.notify("Demo reset to the freshly seeded ecosystem.");
  }, [relayerUrl, afterReset, queryClient, tx]);

  return { run, reset, running, acknowledged };
}
