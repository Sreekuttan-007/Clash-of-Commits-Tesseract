import { formatEther, type Address, type Hex } from "viem";

/** 0x1234…abcd. */
export const shortAddress = (address: Address): string => `${address.slice(0, 6)}…${address.slice(-4)}`;
export const shortHash = (hash: Hex): string => `${hash.slice(0, 8)}…${hash.slice(-6)}`;

/** ETH with at most 4 decimals and no trailing zeros: 1.5, 0.05, 0.0001. */
export function formatEth(wei: bigint): string {
  const [whole = "0", fraction = ""] = formatEther(wei).split(".");
  const trimmed = fraction.slice(0, 4).replace(/0+$/, "");
  return trimmed ? `${whole}.${trimmed}` : whole;
}

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["day", 86_400],
  ["hour", 3_600],
  ["minute", 60],
  ["second", 1],
];
const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

/** "5 minutes ago", "in 3 days". `now` is injectable for tests. */
export function relativeTime(unixSeconds: number, now = Date.now() / 1000): string {
  const delta = unixSeconds - now;
  for (const [unit, size] of UNITS) {
    if (Math.abs(delta) >= size || unit === "second") return rtf.format(Math.round(delta / size), unit);
  }
  return "now";
}

/** A block explorer link for a transaction, when the deployment names an explorer. */
export function explorerTxUrl(explorerUrl: string | undefined, hash: Hex): string | undefined {
  return explorerUrl ? `${explorerUrl.replace(/\/$/, "")}/tx/${hash}` : undefined;
}
