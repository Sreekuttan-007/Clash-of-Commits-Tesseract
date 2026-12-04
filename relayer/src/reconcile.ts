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
export async function reconcileDeliveries(options: ReconcileOptions): Promise<ReconcileResult> {
  const fetchFn = options.fetchFn ?? fetch;
  const base = `${options.baseUrl ?? "https://api.github.com"}/repos/${options.repo}/hooks/${options.hookId}/deliveries`;
  const headers = {
    accept: "application/vnd.github+json",
    authorization: `Bearer ${options.token}`,
    "x-github-api-version": "2022-11-28",
    "user-agent": "kascade-reconcile",
  };

  const listing = await fetchFn(`${base}?per_page=100`, { headers });
  if (!listing.ok) throw new Error(`Listing deliveries failed: HTTP ${listing.status}`);
  const deliveries = ((await listing.json()) as HookDelivery[]).filter(
    (delivery) => new Date(delivery.delivered_at) >= options.since,
  );

  // Group attempts by GUID; remember the newest failed attempt to redeliver.
  const byGuid = new Map<string, { succeeded: boolean; failedAttempt?: HookDelivery }>();
  for (const delivery of deliveries) {
    const entry = byGuid.get(delivery.guid) ?? { succeeded: false };
    if (isSuccess(delivery.status_code)) entry.succeeded = true;
    else if (!entry.failedAttempt || delivery.id > entry.failedAttempt.id) entry.failedAttempt = delivery;
    byGuid.set(delivery.guid, entry);
  }

  const redelivered: string[] = [];
  for (const [guid, { succeeded, failedAttempt }] of byGuid) {
    if (succeeded || !failedAttempt) continue;

    if (!options.dryRun) {
      const response = await fetchFn(`${base}/${failedAttempt.id}/attempts`, { method: "POST", headers });
      if (!response.ok) {
        options.log.error("redelivery request failed", { guid, status: response.status });
        continue;
      }
    }
    options.log.info(options.dryRun ? "would redeliver" : "requested redelivery", { guid, event: failedAttempt.event });
    redelivered.push(guid);
  }

  return { checked: byGuid.size, redelivered };
}
