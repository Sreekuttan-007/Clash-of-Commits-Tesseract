import { keccak256, toBytes, type Hex } from "viem";

const STORAGE_KEY = "kascade:pr-urls";

function read(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}") as Record<string, string>;
  } catch {
    return {};
  }
}

/** The contract stores only a hash of the PR URL. Remember the URL locally so the UI can show it. */
export function rememberPr(url: string): Hex {
  const hash = keccak256(toBytes(url.trim()));
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...read(), [hash]: url.trim() }));
  } catch {
    // storage unavailable (private window): the hash on-chain is still authoritative
  }
  return hash;
}

/** The pull request URL behind an on-chain hash, if this browser submitted it. */
export const prUrlFor = (hash: Hex): string | undefined => read()[hash];

/** Only http(s) URLs are accepted, and only those are ever rendered as links. */
export function isHttpUrl(text: string): boolean {
  try {
    const url = new URL(text.trim());
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}
