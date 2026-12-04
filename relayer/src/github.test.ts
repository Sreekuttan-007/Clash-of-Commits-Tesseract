import { test } from "node:test";
import assert from "node:assert/strict";
import { keccak256, toBytes } from "viem";
import {
  buildReleasePayload,
  classifyRelease,
  ReleaseKind,
  signGitHubPayload,
  toUpstreamEvent,
  verifyGitHubSignature,
} from "./github.js";

const SECRET = "test-secret";

test("accepts a body signed with the shared secret", () => {
  const body = '{"hello":"world"}';
  assert.equal(verifyGitHubSignature(body, signGitHubPayload(body, SECRET), SECRET), true);
});

test("rejects a tampered body, a wrong secret and a missing header", () => {
  const body = '{"hello":"world"}';
  const header = signGitHubPayload(body, SECRET);
  assert.equal(verifyGitHubSignature('{"hello":"mallory"}', header, SECRET), false);
  assert.equal(verifyGitHubSignature(body, signGitHubPayload(body, "other"), SECRET), false);
  assert.equal(verifyGitHubSignature(body, undefined, SECRET), false);
  assert.equal(verifyGitHubSignature(body, "sha1=abc", SECRET), false);
});

test("classifies releases by notes first, then by semver shape", () => {
  assert.equal(classifyRelease("v1.2.3", "Fixes CVE-2024-3094"), ReleaseKind.Critical);
  assert.equal(classifyRelease("v1.2.3", "[critical] hotfix"), ReleaseKind.Critical);
  assert.equal(classifyRelease("v1.3.0", "BREAKING CHANGE: renamed init()"), ReleaseKind.Major);
  assert.equal(classifyRelease("v2.0.0"), ReleaseKind.Major);
  assert.equal(classifyRelease("2.1.0"), ReleaseKind.Minor);
  assert.equal(classifyRelease("v2.1.4"), ReleaseKind.Patch);
  assert.equal(classifyRelease("nightly"), ReleaseKind.Patch);
});

test("maps a published release to an upstream event with on-chain ids", () => {
  const payload = buildReleasePayload({ repo: "acme/lib-a", tag: "v2.0.0", releaseId: 7 });
  const event = toUpstreamEvent(payload, new Date("2026-12-04T00:00:00Z"));
  assert.ok(event);
  // Same hash the ProjectRegistry uses: keccak256(bytes(name)).
  assert.equal(event.upstreamId, keccak256(toBytes("acme/lib-a")));
  assert.equal(event.eventId, keccak256(toBytes("github:release:acme/lib-a:7")));
  assert.equal(event.kind, ReleaseKind.Major);
  assert.equal(event.issuedAt, 1796342400n);
});

test("a redelivered webhook produces the same event id", () => {
  const payload = buildReleasePayload({ repo: "acme/lib-a", tag: "v2.0.0", releaseId: 7 });
  assert.equal(toUpstreamEvent(payload)?.eventId, toUpstreamEvent(payload)?.eventId);
});

test("ignores drafts, pre-releases and non-publish actions", () => {
  const base = buildReleasePayload({ repo: "acme/lib-a", tag: "v2.0.0" });
  assert.equal(toUpstreamEvent({ ...base, action: "edited" }), null);
  assert.equal(toUpstreamEvent({ ...base, release: { ...base.release, prerelease: true } }), null);
  assert.equal(toUpstreamEvent({ ...base, release: { ...base.release, draft: true } }), null);
});
