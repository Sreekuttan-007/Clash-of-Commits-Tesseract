import { useEffect, useState } from "react";

/**
 * Becomes true once the browser is idle (or after `timeoutMs` at most), so heavy, decorative work
 * such as the 3D sign-in scene starts only after the page is interactive.
 */
export function useIdle(timeoutMs = 1_500): boolean {
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    if ("requestIdleCallback" in window) {
      const id = window.requestIdleCallback(() => setIdle(true), { timeout: timeoutMs });
      return () => window.cancelIdleCallback(id);
    }
    const id = setTimeout(() => setIdle(true), 200);
    return () => clearTimeout(id);
  }, [timeoutMs]);
  return idle;
}
