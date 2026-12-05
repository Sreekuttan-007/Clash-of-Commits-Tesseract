import { useEffect, useRef } from "react";
import { cascadeFromActivity, cascadeSignature, type Cascade } from "@/lib/cascade";
import type { Ecosystem } from "@/lib/domain";
import type { ActivityEntry } from "./activity";

/** Events of one cascade can arrive in several batches; wait this long for them to settle. */
export const SETTLE_MS = 700;

/**
 * Plays a real cascade by itself when its events arrive. Each cascade plays once; if later events
 * of the same transaction arrive in another batch, it plays again in full.
 */
export function useLiveCascade(
  entries: ActivityEntry[] | undefined,
  ecosystem: Ecosystem | undefined,
  play: (cascade: Cascade) => void,
): void {
  const played = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!ecosystem) return;
    const id = setTimeout(() => {
      const live = cascadeFromActivity(entries, ecosystem);
      if (live?.txHash && cascadeSignature(live) !== played.current) {
        played.current = cascadeSignature(live);
        play(live);
      }
    }, SETTLE_MS);
    return () => clearTimeout(id);
  }, [entries, ecosystem, play]);
}
