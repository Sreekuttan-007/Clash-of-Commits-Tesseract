/**
 * Whether the demo wallet is signed in. It only counts as signed in after the person chose it on
 * the sign-in page, so a first visit always lands on that page instead of being signed in silently.
 */
const KEY = "kascade:dev-session";

export function isDevSignedIn(): boolean {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

/** Records whether the person signed in with the demo wallet in this tab. */
export function setDevSignedIn(value: boolean): void {
  try {
    if (value) localStorage.setItem(KEY, "1");
    else localStorage.removeItem(KEY);
  } catch {
    // storage blocked: the session lasts for this page only
  }
}
