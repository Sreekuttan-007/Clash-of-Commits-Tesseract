import type { Logger } from "./logger.js";

type FetchLike = typeof fetch;

/** One delivery attempt as listed by GitHub's "List deliveries for a repository webhook". */
interface HookDelivery {
  id: number;
  /** Same for the original delivery and every redelivery of it. */
  guid: string;
  delivered_at: string;
  status_code: number;
  event: string;
}

/** Which webhook to reconcile, since when, and with what credentials. */
export interface ReconcileOptions {
  /** `owner/name` of the repository that owns the webhook. */
  repo: string;
  hookId: number;
  token: string;
  /** Only deliveries newer than this are considered; GitHub keeps about three days. */
  since: Date;
  /** Report what would be redelivered without asking GitHub to do it. */
  dryRun?: boolean;
  fetchFn?: FetchLike;
  baseUrl?: string;
  log: Logger;
}

/** How many deliveries were checked and which were redelivered. */
export interface ReconcileResult {
  /** Distinct deliveries (by GUID) examined. */
  checked: number;
  /** GUIDs for which a redelivery was requested (or would be, in a dry run). */
  redelivered: string[];
}

const isSuccess = (statusCode: number): boolean => statusCode >= 200 && statusCode < 300;

/**
 * Finds webhook deliveries that never reached the relayer (it was down, or answered with an
 * error) and asks GitHub to redeliver them.
 *
 * GitHub does not retry on its own, so a relayer outage would otherwise silently lose events.
 * A delivery is "failed" only if none of its attempts succeeded, so running this twice, or
 * while a redelivery is in flight, does nothing harmful. Redelivery reuses the same GUID,
 * which the relayer de-duplicates, so even a needless redelivery cannot double-process.
 */
const GITHUB_API = "https://api.github.com";
const GITHUB_API_VERSION = "2022-11-28";
/** GitHub's maximum page size; it keeps about three days of deliveries, well under one page for a demo. */
const PAGE_SIZE = 100;

function githubHeaders(token: string): Record<string, string> {
  return {
    accept: "application/vnd.github+json",
    authorization: `Bearer ${token}`,
    "x-github-api-version": GITHUB_API_VERSION,
    "user-agent": "kascade-reconcile",
  };
}

interface DeliveryOutcome {
  succeeded: boolean;
  /** The newest failed attempt: the one to redeliver. */
  failedAttempt?: HookDelivery;
}

/** Groups attempts by GUID: a delivery succeeded if any attempt did. */
function groupByGuid(deliveries: readonly HookDelivery[]): Map<string, DeliveryOutcome> {
  const byGuid = new Map<string, DeliveryOutcome>();
  for (const delivery of deliveries) {
    const entry = byGuid.get(delivery.guid) ?? { succeeded: false };
    if (isSuccess(delivery.status_code)) entry.succeeded = true;
    else if (!entry.failedAttempt || delivery.id > entry.failedAttempt.id) entry.failedAttempt = delivery;
    byGuid.set(delivery.guid, entry);
  }
  return byGuid;
}

/** Asks GitHub to redeliver one failed delivery (or only logs it in a dry run). True when requested. */
async function redeliver(
  guid: string,
  attempt: HookDelivery,
  ctx: { base: string; headers: Record<string, string>; fetchFn: FetchLike; dryRun: boolean; log: Logger },
): Promise<boolean> {
  if (!ctx.dryRun) {
    const response = await ctx.fetchFn(`${ctx.base}/${attempt.id}/attempts`, { method: "POST", headers: ctx.headers });
    if (!response.ok) {
      ctx.log.error("redelivery request failed", { guid, status: response.status });
      return false;
    }
  }
  ctx.log.info(ctx.dryRun ? "would redeliver" : "requested redelivery", { guid, event: attempt.event });
  return true;
}

/** One page of the hook's recent deliveries, keeping those at or after `since`. */
async function listDeliveriesSince(
  ctx: { base: string; headers: Record<string, string>; fetchFn: typeof fetch },
  since: Date,
): Promise<HookDelivery[]> {
  const listing = await ctx.fetchFn(`${ctx.base}?per_page=${PAGE_SIZE}`, { headers: ctx.headers });
  if (!listing.ok) throw new Error(`Listing deliveries failed: HTTP ${listing.status}`);
  return ((await listing.json()) as HookDelivery[]).filter((delivery) => new Date(delivery.delivered_at) >= since);
}

/**
 * Lists recent deliveries of one repository webhook, finds those whose every attempt failed,
 * and asks GitHub to redeliver them (see the module comment above for why this is safe to repeat).
 */
export async function reconcileDeliveries(options: ReconcileOptions): Promise<ReconcileResult> {
  const ctx = {
    base: `${options.baseUrl ?? GITHUB_API}/repos/${options.repo}/hooks/${options.hookId}/deliveries`,
    headers: githubHeaders(options.token),
    fetchFn: options.fetchFn ?? fetch,
    dryRun: options.dryRun ?? false,
    log: options.log,
  };
  const byGuid = groupByGuid(await listDeliveriesSince(ctx, options.since));
  const redelivered: string[] = [];
  for (const [guid, { succeeded, failedAttempt }] of byGuid) {
    if (succeeded || !failedAttempt) continue;
    if (await redeliver(guid, failedAttempt, ctx)) redelivered.push(guid);
  }
  return { checked: byGuid.size, redelivered };
}
