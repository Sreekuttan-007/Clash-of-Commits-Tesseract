import { encodePacked, keccak256, padHex, type Hex } from "viem";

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

const isRecord = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const asRecord = (value: unknown): Json | undefined => (isRecord(value) ? value : undefined);
const asString = (value: unknown): string | undefined => (typeof value === "string" ? value : undefined);
/** Parses an ISO-8601 timestamp into unix seconds, or undefined if it is absent or invalid. */
const asUnixSeconds = (value: unknown): number | undefined => {
  const millis = typeof value === "string" ? Date.parse(value) : Number.NaN;
  return Number.isNaN(millis) ? undefined : Math.floor(millis / 1000);
};
const asId = (value: unknown): bigint | undefined =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? BigInt(value) : undefined;

function repositoryOf(payload: Json): { id: bigint; fullName: string } | undefined {
  const repository = asRecord(payload.repository);
  const id = asId(repository?.id);
  const fullName = asString(repository?.full_name);
  return id !== undefined && fullName !== undefined ? { id, fullName } : undefined;
}

const ignored = (reason: string): Classification => ({ type: "ignored", reason });

function classifyReleaseEvent(payload: Json): Classification {
  const action = asString(payload.action);
  // `published` is a new release; `released` is a pre-release promoted to a full release.
  // `created` and `edited` fire for drafts and for tweaks to notes, and must not trigger money.
  if (action !== "published" && action !== "released") return ignored(`release action "${action}" is not actionable`);

  const release = asRecord(payload.release);
  const repository = repositoryOf(payload);
  const releaseId = asId(release?.id);
  const tag = asString(release?.tag_name);
  if (!release || !repository || releaseId === undefined || !tag) return ignored("malformed release payload");

  if (release.draft === true) return ignored("draft release");
  // A pre-release is announced as `published` and later promoted with `released`; acting on the
  // first would consume the event id and block the real release.
  if (release.prerelease === true) return ignored("pre-release");

  const notes = `${asString(release.name) ?? ""}\n${asString(release.body) ?? ""}`;
  return {
    type: "event",
    event: {
      kind: EventKind.Release,
      severity: classifyRelease(tag, notes),
      repoId: repository.id,
      repoFullName: repository.fullName,
      eventId: eventIdFor(EventKind.Release, repository.id, releaseId),
      tag,
      immutable: typeof release.immutable === "boolean" ? release.immutable : undefined,
      occurredAt: asUnixSeconds(release.published_at),
    },
  };
}

function classifyAdvisory(payload: Json, key: "repository_advisory" | "security_advisory"): Classification {
  if (asString(payload.action) !== "published") return ignored(`${key} action is not "published"`);

  const advisory = asRecord(payload[key]);
  const ghsaId = asString(advisory?.ghsa_id);
  if (!ghsaId) return ignored("advisory without a GHSA id");

  const repository = repositoryOf(payload);
  if (!repository) return ignored("advisory is not tied to a repository");

  return {
    type: "event",
    event: {
      kind: EventKind.Advisory,
      severity: Severity.Critical, // every published advisory pauses grants, whatever its CVSS band
      repoId: repository.id,
      repoFullName: repository.fullName,
      eventId: eventIdFor(EventKind.Advisory, repository.id, ghsaId),
      occurredAt: asUnixSeconds(advisory?.published_at),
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
