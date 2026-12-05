import { encodePacked, keccak256, padHex, type Hex } from "viem";
import { z } from "zod";

/** Mirrors `EventKind` in contracts/src/Types.sol. */
export const EventKind = { Release: 0, Advisory: 1 } as const;
export type EventKind = (typeof EventKind)[keyof typeof EventKind];

/** Mirrors `Severity` in contracts/src/Types.sol. */
export const Severity = { Patch: 0, Minor: 1, Major: 2, Critical: 3 } as const;
export type Severity = (typeof Severity)[keyof typeof Severity];

/** The payload the oracle signs. Mirrors `EventAdapter.UpstreamEvent`. */
export interface UpstreamEvent {
  eventId: Hex;
  kind: EventKind;
  repoId: bigint;
  commitSha: Hex;
  severity: Severity;
  issuedAt: bigint;
  deadline: bigint;
}

/** What a webhook delivery means, before the commit SHA is resolved and the event is signed. */
export interface ObservedEvent {
  kind: EventKind;
  severity: Severity;
  repoId: bigint;
  repoFullName: string;
  /** Domain-separated id of the real-world event; see `eventIdFor`. */
  eventId: Hex;
  /** Release tag to resolve to a commit. Absent for advisories. */
  tag?: string;
  /** `release.immutable` as reported by GitHub, for the audit log. */
  immutable?: boolean;
  /**
   * When the event really happened (unix seconds), from GitHub's `published_at`. The oracle
   * attests this, not the time the relayer got round to processing it, so a delayed or
   * redelivered webhook cannot trigger commitments created after the real event.
   */
  occurredAt?: number;
}

/** What a webhook means: an event to submit, or the reason it is ignored. */
export type Classification = { type: "event"; event: ObservedEvent } | { type: "ignored"; reason: string };

const RELEASE_DOMAIN = "kascade:release:v1";
const ADVISORY_DOMAIN = "kascade:advisory:v1";

/**
 * The semantic event id: `keccak256(domain, repository.id, release.id)`.
 *
 * It uses GitHub's numeric ids, never `full_name` (which changes on rename) and never
 * signature bytes (which can be re-encoded). A redelivered or edited webhook for the same
 * release therefore maps to the same id, and the contract rejects the second one.
 */
export function eventIdFor(kind: EventKind, repoId: bigint, externalId: string | bigint): Hex {
  if (kind === EventKind.Release) {
    return keccak256(encodePacked(["string", "uint64", "uint64"], [RELEASE_DOMAIN, repoId, BigInt(externalId)]));
  }
  return keccak256(encodePacked(["string", "uint64", "string"], [ADVISORY_DOMAIN, repoId, String(externalId)]));
}

const SEMVER = /^v?(\d+)\.(\d+)\.(\d+)/;
const CRITICAL_MARKERS = /\[critical\]|\bsecurity\b|\bCVE-\d{4}-\d+/i;
const BREAKING_MARKERS = /BREAKING CHANGE|\[breaking\]/i;

/**
 * How disruptive a release is, from its notes and tag.
 * Security markers win, then explicit breaking-change notes, then the shape of the semver tag
 * (x.0.0 is Major, x.y.0 is Minor, anything else is a Patch).
 */
export function classifyRelease(tag: string, notes = ""): Severity {
  if (CRITICAL_MARKERS.test(notes)) return Severity.Critical;
  if (BREAKING_MARKERS.test(notes)) return Severity.Major;

  const match = SEMVER.exec(tag);
  if (!match) return Severity.Patch;
  const [, , minor, patch] = match;
  if (minor === "0" && patch === "0") return Severity.Major;
  if (patch === "0") return Severity.Minor;
  return Severity.Patch;
}

type Json = Record<string, unknown>;

const isRecord = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Parses an ISO-8601 timestamp into unix seconds, or undefined if it is absent or invalid. */
const asUnixSeconds = (value: string | null | undefined): number | undefined => {
  const millis = typeof value === "string" ? Date.parse(value) : Number.NaN;
  return Number.isNaN(millis) ? undefined : Math.floor(millis / 1000);
};

// ---- Webhook payload schemas: only the fields Kascade reads, validated at the boundary. ----

/** GitHub's numeric ids: positive, exact in a JS number, carried as bigint for the contract. */
const GitHubId = z
  .number()
  .int()
  .positive()
  .max(Number.MAX_SAFE_INTEGER)
  .transform((n) => BigInt(n));

const RepositorySchema = z.object({ id: GitHubId, full_name: z.string().min(1) });

const ReleasePayloadSchema = z.object({
  repository: RepositorySchema,
  release: z.object({
    id: GitHubId,
    tag_name: z.string().min(1),
    name: z.string().nullish(),
    body: z.string().nullish(),
    draft: z.boolean().optional(),
    prerelease: z.boolean().optional(),
    immutable: z.boolean().optional(),
    published_at: z.string().nullish(),
  }),
});

const AdvisorySchema = z.object({ ghsa_id: z.string().min(1), published_at: z.string().nullish() });

const ignored = (reason: string): Classification => ({ type: "ignored", reason });
const actionOf = (payload: Json) => (typeof payload.action === "string" ? payload.action : undefined);

type ReleasePayload = z.infer<typeof ReleasePayloadSchema>;

/** The parsed payload of a release that should move money, or why it should not. */
function actionableRelease(payload: Json): { ok: ReleasePayload } | Classification {
  const action = actionOf(payload);
  // `published` is a new release; `released` is a pre-release promoted to a full release.
  // `created` and `edited` fire for drafts and for tweaks to notes, and must not trigger money.
  if (action !== "published" && action !== "released")
    return ignored(`release action "${action ?? "none"}" is not actionable`);

  const parsed = ReleasePayloadSchema.safeParse(payload);
  if (!parsed.success) return ignored("malformed release payload");
  if (parsed.data.release.draft === true) return ignored("draft release");
  // A pre-release is announced as `published` and later promoted with `released`; acting on the
  // first would consume the event id and block the real release.
  if (parsed.data.release.prerelease === true) return ignored("pre-release");
  return { ok: parsed.data };
}

function classifyReleaseEvent(payload: Json): Classification {
  const actionable = actionableRelease(payload);
  if (!("ok" in actionable)) return actionable;
  const { repository, release } = actionable.ok;

  const notes = `${release.name ?? ""}\n${release.body ?? ""}`;
  return {
    type: "event",
    event: {
      kind: EventKind.Release,
      severity: classifyRelease(release.tag_name, notes),
      repoId: repository.id,
      repoFullName: repository.full_name,
      eventId: eventIdFor(EventKind.Release, repository.id, release.id),
      tag: release.tag_name,
      immutable: release.immutable,
      occurredAt: asUnixSeconds(release.published_at),
    },
  };
}

function classifyAdvisory(payload: Json, key: "repository_advisory" | "security_advisory"): Classification {
  if (actionOf(payload) !== "published") return ignored(`${key} action is not "published"`);

  const advisory = AdvisorySchema.safeParse(payload[key]);
  if (!advisory.success) return ignored("advisory without a GHSA id");

  const repository = RepositorySchema.safeParse(payload.repository);
  if (!repository.success) return ignored("advisory is not tied to a repository");

  return {
    type: "event",
    event: {
      kind: EventKind.Advisory,
      severity: Severity.Critical, // every published advisory pauses grants, whatever its CVSS band
      repoId: repository.data.id,
      repoFullName: repository.data.full_name,
      eventId: eventIdFor(EventKind.Advisory, repository.data.id, advisory.data.ghsa_id),
      occurredAt: asUnixSeconds(advisory.data.published_at),
    },
  };
}

/** Decides what a verified webhook delivery means. Pure: no network, no clock. */
export function classifyDelivery(eventName: string, payload: unknown): Classification {
  if (!isRecord(payload)) return ignored("payload is not a JSON object");

  switch (eventName) {
    case "release":
      return classifyReleaseEvent(payload);
    case "repository_advisory":
    case "security_advisory":
      return classifyAdvisory(payload, eventName);
    case "ping":
      return ignored("ping");
    default:
      return ignored(`event "${eventName}" is not handled`);
  }
}

/** Left-aligns a 20-byte git SHA in the 32-byte field the contract expects. */
export function commitShaToBytes32(sha: string | undefined): Hex {
  if (sha === undefined) return padHex("0x", { size: 32 });
  if (!/^[0-9a-f]{40}$/i.test(sha)) throw new Error(`Not a git commit SHA: ${sha}`);
  return padHex(`0x${sha.toLowerCase()}`, { dir: "right", size: 32 });
}
