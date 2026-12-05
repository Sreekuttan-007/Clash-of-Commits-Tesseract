import { useEffect, useState } from "react";
import { isAddress } from "viem";
import { ADDRESS_HEX_LENGTH, addressProgress, isPasteJump, linkedBlocks } from "@/lib/chainProgress";

/** A paste links one block every this many milliseconds: fast, but every link is still seen. */
export const PASTE_STEP_MS = 50;
/** How long the light pulse runs along the finished chain before entry unlocks. */
export const PULSE_MS = 900;

/**
 * The sign-in page's address field and the chain it drives. Typing links blocks in step with the
 * characters; a paste (or `fill`) links them one after another; a valid, fully linked address
 * fires the pulse and then reports `ready`.
 */
export function useAddressChain(total: number, reduced: boolean) {
  const [address, setAddress] = useState("");
  const [touched, setTouched] = useState(false);
  const [fast, setFast] = useState(false);

  const progress = addressProgress(address);
  const valid = isAddress(address.trim());
  const shown = useLinkedBlocks(linkedBlocks(progress, total), { fast, reduced, setFast });
  const { pulseKey, ready } = useCompletionPulse(valid && shown === total, reduced);

  return {
    address,
    valid,
    shown,
    pulseKey,
    ready,
    /** Valid hex characters typed so far, out of ADDRESS_HEX_LENGTH. */
    hex: Math.round(progress * ADDRESS_HEX_LENGTH),
    showError: touched && address.trim() !== "" && !valid,
    /** For the input's onChange: a paste-sized jump plays the fast assembly. */
    type(next: string) {
      if (isPasteJump(address, next)) setFast(true);
      setAddress(next);
      if (next.trim().length >= 42) setTouched(true);
    },
    paste: () => setFast(true),
    blur: () => setTouched(true),
    /** Puts a whole address in at once with the fast assembly, as the demo button does. */
    fill(next: string) {
      setFast(true);
      setAddress(next);
    },
  };
}

/**
 * How many blocks are drawn linked. Normally it follows `desired` at once; in `fast` mode (a paste)
 * it walks there one block per PASTE_STEP_MS, then turns `fast` off.
 */
function useLinkedBlocks(
  desired: number,
  mode: { fast: boolean; reduced: boolean; setFast: (fast: boolean) => void },
): number {
  const [shown, setShown] = useState(0);
  const { fast, reduced, setFast } = mode;
  useEffect(() => {
    if (!fast || reduced) {
      setShown(desired);
      return;
    }
    // Driven by elapsed time from where the chain stands now, so a slow frame never stretches it.
    let current = 0;
    setShown((s) => (current = s));
    const started = performance.now();
    const id = setInterval(() => {
      const steps = Math.floor((performance.now() - started) / PASTE_STEP_MS);
      const next = current + Math.sign(desired - current) * Math.min(steps, Math.abs(desired - current));
      setShown(next);
      if (next === desired) {
        clearInterval(id);
        setFast(false);
      }
    }, PASTE_STEP_MS / 2);
    return () => clearInterval(id);
  }, [fast, reduced, desired, setFast]);
  return shown;
}

/** Once the chain is complete: a pulse key for the light animation, then `ready` after PULSE_MS. */
function useCompletionPulse(complete: boolean, reduced: boolean) {
  const [pulseKey, setPulseKey] = useState<number | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!complete) {
      setPulseKey(null);
      setReady(false);
      return;
    }
    setPulseKey(Date.now());
    const id = setTimeout(() => setReady(true), reduced ? 0 : PULSE_MS);
    return () => clearTimeout(id);
  }, [complete, reduced]);
  return { pulseKey, ready };
}
