import { useEffect, useMemo, useState } from "react";
import { recentFires, type ActivityEntry } from "./activity";

const WINDOW_MS = 4_000;

/**
 * The commitments that fired in the last few seconds, as a stable array: it only changes when a
 * pulse starts or ends, so the graph does not rebuild while nothing moves. A once-a-second check
 * runs only while something is pulsing, to clear pulses as they expire.
 */
export function useRecentPulses(entries: ActivityEntry[] | undefined) {
  const [now, setNow] = useState(() => Date.now());
  const fires = recentFires(entries, WINDOW_MS, now);
  const key = fires.map((f) => `${f.id}:${f.seenAt}`).join(",");

  useEffect(() => {
    if (!key) return;
    const id = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(id);
  }, [key]);

  // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` captures everything `fires` holds
  return useMemo(() => fires, [key]);
}
