import { createHmac, timingSafeEqual } from "node:crypto";
import { keccak256, toBytes, type Hex } from "viem";

/** Mirrors `ReleaseKind` in contracts/src/Types.sol. */
export const ReleaseKind = { Patch: 0, Minor: 1, Major: 2, Critical: 3 } as const;
export type ReleaseKind = (typeof ReleaseKind)[keyof typeof ReleaseKind];

/** The subset of GitHub's `release` webhook payload the relayer reads. */
export interface GitHubReleasePayload {
  action: string;
  release: {
    id: number;
    tag_name: string;
    name?: string | null;
    body?: string | null;
    prerelease: boolean;
    draft?: boolean;
  };
  repository: { full_name: string };
}

/** Mirrors `EventAdapter.UpstreamEvent`. */
export interface UpstreamEvent {
  eventId: Hex;
  upstreamId: Hex;
  kind: ReleaseKind;
  issuedAt: bigint;
}

/** `sha256=<hex>` HMAC that GitHub sends in the X-Hub-Signature-256 header. */
export function signGitHubPayload(rawBody: string | Buffer, secret: string): string {
  return `sha256=${createHmac("sha256", secret).update(rawBody).digest("hex")}`;
}

/** Constant-time check that a webhook body really came from GitHub. */
export function verifyGitHubSignature(rawBody: string | Buffer, header: string | undefined, secret: string): boolean {
  if (!header?.startsWith("sha256=")) return false;
  const expected = Buffer.from(signGitHubPayload(rawBody, secret));
  const received = Buffer.from(header);
  return expected.length === received.length && timingSafeEqual(expected, received);
}

const SEMVER = /^v?(\d+)\.(\d+)\.(\d+)/;
const CRITICAL_MARKERS = /\[critical\]|\bsecurity\b|\bCVE-\d{4}-\d+/i;
const BREAKING_MARKERS = /BREAKING CHANGE|\[breaking\]/i;

/**
 * Decides how disruptive a release is from its tag and notes.
 * Security markers win, then explicit breaking-change notes, then the semver shape
 * of the tag (x.0.0 is Major, x.y.0 is Minor, anything else is Patch).
 */
export function classifyRelease(tag: string, notes = ""): ReleaseKind {
  if (CRITICAL_MARKERS.test(notes)) return ReleaseKind.Critical;
  if (BREAKING_MARKERS.test(notes)) return ReleaseKind.Major;

  const match = SEMVER.exec(tag);
  if (!match) return ReleaseKind.Patch;
  const [, , minor, patch] = match;
  if (minor === "0" && patch === "0") return ReleaseKind.Major;
  if (patch === "0") return ReleaseKind.Minor;
  return ReleaseKind.Patch;
}

/** Project id used on-chain: keccak256 of the repository full name, like the registry. */
export function projectIdFor(repoFullName: string): Hex {
  return keccak256(toBytes(repoFullName));
}

/**
 * Turns a GitHub release webhook into an upstream event, or `null` when the
 * delivery should be ignored (drafts, pre-releases, edits, deletions).
 * The event id is derived from GitHub's release id, so a redelivered webhook maps to
 * the same id and the adapter rejects it as a replay.
 */
export function toUpstreamEvent(payload: GitHubReleasePayload, now: Date = new Date()): UpstreamEvent | null {
  const { action, release, repository } = payload;
  if (action !== "published" || release.prerelease || release.draft) return null;

  const notes = `${release.name ?? ""}\n${release.body ?? ""}`;
  return {
    eventId: keccak256(toBytes(`github:release:${repository.full_name}:${release.id}`)),
    upstreamId: projectIdFor(repository.full_name),
    kind: classifyRelease(release.tag_name, notes),
    issuedAt: BigInt(Math.floor(now.getTime() / 1000)),
  };
}

/** Builds a realistic `release.published` payload for demos and tests. */
export function buildReleasePayload(options: {
  repo: string;
  tag: string;
  notes?: string;
  releaseId?: number;
}): GitHubReleasePayload {
  return {
    action: "published",
    release: {
      id: options.releaseId ?? Date.now(),
      tag_name: options.tag,
      name: options.tag,
      body: options.notes ?? "",
      prerelease: false,
      draft: false,
    },
    repository: { full_name: options.repo },
  };
}
