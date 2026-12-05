import { useQueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import type { Abi, Address, Hex } from "viem";
import { useAccount, usePublicClient, useWriteContract } from "wagmi";
import { explainError } from "@/lib/errors";

export type TxState = "signing" | "pending" | "confirmed" | "failed";

export interface TxRecord {
  id: number;
  label: string;
  state: TxState;
  hash?: Hex;
  error?: string;
}

interface TxContextValue {
  txs: TxRecord[];
  /** The latest status sentence, for the ARIA live region. */
  announcement: string;
  run: (label: string, request: WriteRequest, options?: RunOptions) => Promise<Hex>;
  /** Speaks a message through the live region, e.g. for non-transaction results. */
  notify: (message: string) => void;
  dismiss: (id: number) => void;
}

interface WriteRequest {
  address: `0x${string}`;
  abi: Abi;
  functionName: string;
  args?: readonly unknown[];
  value?: bigint;
}

interface RunOptions {
  /** Simulate as this account instead of the one the last render saw (the demo guide switches personas). */
  account?: Address;
}

const TxContext = createContext<TxContextValue | null>(null);

/**
 * Sends transactions with the lifecycle a user needs to see: signing, pending, then confirmed
 * or failed with a readable reason. The request is simulated first so a revert surfaces as a
 * decoded contract error instead of an opaque wallet failure.
 */
export function TxProvider({ children }: { children: ReactNode }) {
  const { writeContractAsync } = useWriteContract();
  const client = usePublicClient();
  const { address } = useAccount();
  const queryClient = useQueryClient();
  const [txs, setTxs] = useState<TxRecord[]>([]);
  const [announcement, setAnnouncement] = useState("");
  const nextId = useRef(1);

  const update = useCallback((id: number, patch: Partial<TxRecord>) => {
    setTxs((all) => all.map((tx) => (tx.id === id ? { ...tx, ...patch } : tx)));
  }, []);

  const run = useCallback(
    async (label: string, request: WriteRequest, options: RunOptions = {}): Promise<Hex> => {
      const id = nextId.current++;
      setTxs((all) => [...all.slice(-4), { id, label, state: "signing" }]);
      setAnnouncement(`${label}: waiting for your wallet.`);
      try {
        if (!client) throw new Error("Not connected to the chain.");
        // `account` lets a caller act as a persona it has just switched to, before React re-renders.
        await client.simulateContract({ ...request, account: options.account ?? address } as never);
        const hash = await writeContractAsync(request as never);
        update(id, { state: "pending", hash });
        setAnnouncement(`${label}: transaction sent, waiting for confirmation.`);

        const receipt = await client.waitForTransactionReceipt({ hash });
        if (receipt.status !== "success") throw new Error("The transaction reverted.");
        update(id, { state: "confirmed" });
        setAnnouncement(`${label}: confirmed.`);
        // Successes clear themselves; failures stay until dismissed so the reason can be read.
        setTimeout(() => setTxs((all) => all.filter((tx) => tx.id !== id)), 6_000);
        void queryClient.invalidateQueries();
        return hash;
      } catch (error) {
        const message = explainError(error);
        update(id, { state: "failed", error: message });
        setAnnouncement(`${label} failed. ${message}`);
        throw error;
      }
    },
    [address, client, queryClient, update, writeContractAsync],
  );

  const dismiss = useCallback((id: number) => setTxs((all) => all.filter((tx) => tx.id !== id)), []);
  const value = useMemo(
    () => ({ txs, announcement, run, notify: setAnnouncement, dismiss }),
    [txs, announcement, run, dismiss],
  );
  return <TxContext.Provider value={value}>{children}</TxContext.Provider>;
}

export function useTx(): TxContextValue {
  const value = useContext(TxContext);
  if (!value) throw new Error("useTx must be used inside TxProvider");
  return value;
}
