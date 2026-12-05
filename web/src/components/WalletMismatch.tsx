import { useState } from "react";
import { useAccount } from "wagmi";
import { shortAddress } from "@/lib/format";

/** Remembered for this tab by the sign-in page, so the app can warn if a different wallet connects. */
export const TYPED_ADDRESS_KEY = "kascade:typed-address";

function readTyped(): string | null {
  try {
    return sessionStorage.getItem(TYPED_ADDRESS_KEY);
  } catch {
    return null;
  }
}

/** Says so when the connected wallet is not the address the person typed on the sign-in page. */
export function WalletMismatch() {
  const { address } = useAccount();
  const [typed, setTyped] = useState(readTyped);
  if (!address || !typed || typed.toLowerCase() === address.toLowerCase()) return null;

  const dismiss = () => {
    try {
      sessionStorage.removeItem(TYPED_ADDRESS_KEY);
    } catch {
      // nothing stored
    }
    setTyped(null);
  };

  return (
    <div
      role="status"
      className="mx-5 mt-4 flex items-center justify-between gap-3 rounded-xl border border-amber/40 bg-amber/10 px-4 py-2.5 text-sm sm:mx-8"
    >
      <span>
        Connected with <strong className="font-mono">{shortAddress(address)}</strong>, not the address you typed (
        <span className="font-mono">{shortAddress(typed as `0x${string}`)}</span>). Kascade uses the connected wallet.
      </span>
      <button
        type="button"
        onClick={dismiss}
        className="shrink-0 rounded-md px-2 py-1 text-xs font-semibold text-muted hover:bg-surface-2 hover:text-fg"
      >
        Dismiss
      </button>
    </div>
  );
}
