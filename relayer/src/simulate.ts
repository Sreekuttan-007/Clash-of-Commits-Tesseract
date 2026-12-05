import { randomUUID } from "node:crypto";
import { signPayload } from "./hmac.js";

/** The demo ecosystem. Ids match contracts/script/SeedDemo.s.sol. */
export const DEMO_REPOSITORIES = {
  "acme/lib-a": 1001,
  "acme/project-b": 1002,
  "acme/project-c": 1003,
} as const;

/** A repository the demo can simulate webhooks for. */
export type DemoRepository = keyof typeof DEMO_REPOSITORIES;

export type SimulationKind = "release" | "advisory";

/** A webhook ready to sign and send: event name, delivery id and body. */
export interface SimulatedWebhook {
  eventName: string;
  payload: Record<string, unknown>;
}

const repositoryOf = (fullName: DemoRepository) => ({ id: DEMO_REPOSITORIES[fullName], full_name: fullName });

/** A `release.published` payload shaped like GitHub's, with a critical security note. */
export function buildCriticalRelease(
  repo: DemoRepository,
  uniqueId: number,
  publishedAt = new Date(),
): SimulatedWebhook {
  const tag = `v${(uniqueId % 90) + 2}.0.0`;
  return {
    eventName: "release",
    payload: {
      action: "published",
      release: {
        id: uniqueId,
        tag_name: tag,
        name: `${tag} [critical]`,
        body: "[critical] Fixes a remote code execution vulnerability. BREAKING CHANGE: the parse() API is removed.",
        draft: false,
        prerelease: false,
        immutable: true,
        target_commitish: "main",
        published_at: publishedAt.toISOString(),
      },
      repository: repositoryOf(repo),
    },
  };
}

/** A `repository_advisory.published` payload shaped like GitHub's. */
export function buildAdvisory(repo: DemoRepository, uniqueId: number, publishedAt = new Date()): SimulatedWebhook {
  return {
    eventName: "repository_advisory",
    payload: {
      action: "published",
      repository_advisory: {
        ghsa_id: `GHSA-demo-${uniqueId}`,
        summary: "Prototype pollution in lib-a",
        severity: "critical",
        published_at: publishedAt.toISOString(),
      },
      repository: repositoryOf(repo),
    },
  };
}

/** Builds a realistic GitHub release or advisory webhook for a demo repository. */
export function buildSimulation(kind: SimulationKind, repo: DemoRepository, uniqueId: number): SimulatedWebhook {
  return kind === "release" ? buildCriticalRelease(repo, uniqueId) : buildAdvisory(repo, uniqueId);
}

/**
 * POSTs a webhook to the relayer exactly as GitHub would: raw JSON body, an HMAC-SHA256
 * signature header, and the delivery and event headers. Used by the demo control panel.
 */
export async function sendSignedWebhook(
  url: string,
  secret: string,
  webhook: SimulatedWebhook,
  deliveryId: string = randomUUID(),
): Promise<{ status: number; deliveryId: string; body: unknown }> {
  const raw = JSON.stringify(webhook.payload);
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-github-event": webhook.eventName,
      "x-github-delivery": deliveryId,
      "x-hub-signature-256": signPayload(raw, secret),
    },
    body: raw,
  });
  return { status: response.status, deliveryId, body: await response.json().catch(() => null) };
}
