import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  EventKind,
  Severity,
  classifyDelivery,
  classifyRelease,
  commitShaToBytes32,
  eventIdFor,
  type Classification,
  type ObservedEvent,
} from "./events.js";

const repository = { id: 1001, full_name: "acme/lib-a" };

const releasePayload = (overrides: Record<string, unknown> = {}, action = "published") => ({
  action,
  release: { id: 555, tag_name: "v2.0.0", name: "v2.0.0", body: "", draft: false, prerelease: false, ...overrides },
  repository,
});

function expectEvent(result: Classification): ObservedEvent {
  assert.equal(result.type, "event", result.type === "ignored" ? result.reason : "");
  return result.event;
}

describe("classifyRelease", () => {
  it("reads severity from the tag shape", () => {
    assert.equal(classifyRelease("v2.0.0"), Severity.Major);
    assert.equal(classifyRelease("1.4.0"), Severity.Minor);
    assert.equal(classifyRelease("v1.4.7"), Severity.Patch);
    assert.equal(classifyRelease("nightly"), Severity.Patch);
  });

  it("lets security markers outrank the tag", () => {
    assert.equal(classifyRelease("v1.4.7", "Fixes CVE-2026-1234"), Severity.Critical);
    assert.equal(classifyRelease("v1.4.7", "[critical] patch"), Severity.Critical);
    assert.equal(classifyRelease("v1.4.7", "security release"), Severity.Critical);
  });

  it("treats breaking-change notes as Major", () => {
    assert.equal(classifyRelease("v1.4.7", "BREAKING CHANGE: removed parse()"), Severity.Major);
  });
});

describe("classifyDelivery: releases", () => {
  it("turns a published release into a release event", () => {
    const event = expectEvent(classifyDelivery("release", releasePayload()));
    assert.equal(event.kind, EventKind.Release);
    assert.equal(event.severity, Severity.Major);
    assert.equal(event.repoId, 1001n);
    assert.equal(event.tag, "v2.0.0");
  });

  it("also acts on `released`, a pre-release promoted to a full release", () => {
    expectEvent(classifyDelivery("release", releasePayload({}, "released")));
  });

  it("records release.immutable for the audit log", () => {
    assert.equal(expectEvent(classifyDelivery("release", releasePayload({ immutable: true }))).immutable, true);
    assert.equal(expectEvent(classifyDelivery("release", releasePayload())).immutable, undefined);
  });

  it("ignores actions that must not move money", () => {
    for (const action of ["created", "edited", "deleted", "unpublished", "prereleased"]) {
      const result = classifyDelivery("release", releasePayload({}, action));
      assert.equal(result.type, "ignored", action);
    }
  });

  it("ignores drafts and pre-releases", () => {
    assert.equal(classifyDelivery("release", releasePayload({ draft: true })).type, "ignored");
    assert.equal(classifyDelivery("release", releasePayload({ prerelease: true })).type, "ignored");
  });

  it("ignores malformed payloads instead of throwing", () => {
    assert.equal(classifyDelivery("release", null).type, "ignored");
    assert.equal(classifyDelivery("release", []).type, "ignored");
    assert.equal(classifyDelivery("release", { action: "published" }).type, "ignored");
    assert.equal(classifyDelivery("release", releasePayload({ id: "555" })).type, "ignored", "id must be numeric");
    assert.equal(
      classifyDelivery("release", { ...releasePayload(), repository: { full_name: "x/y" } }).type,
      "ignored",
    );
  });

  it("ignores unrelated events and pings", () => {
    assert.equal(classifyDelivery("push", {}).type, "ignored");
    assert.equal(classifyDelivery("ping", { zen: "Keep it logically awesome." }).type, "ignored");
  });
});

describe("classifyDelivery: advisories", () => {
  const advisory = (key: string, action = "published", ghsa: unknown = "GHSA-aaaa-bbbb-cccc") => ({
    action,
    [key]: { ghsa_id: ghsa, severity: "low" },
    repository,
  });

  it("maps published advisories to a Critical advisory event, whatever their own severity", () => {
    for (const name of ["repository_advisory", "security_advisory"] as const) {
      const event = expectEvent(classifyDelivery(name, advisory(name)));
      assert.equal(event.kind, EventKind.Advisory);
      assert.equal(event.severity, Severity.Critical);
    }
  });

  it("ignores other advisory actions, missing ids and advisories without a repository", () => {
    assert.equal(classifyDelivery("repository_advisory", advisory("repository_advisory", "reported")).type, "ignored");
    assert.equal(
      classifyDelivery("repository_advisory", advisory("repository_advisory", "published", 7)).type,
      "ignored",
    );
    const { repository: _removed, ...noRepo } = advisory("security_advisory");
    assert.equal(classifyDelivery("security_advisory", noRepo).type, "ignored");
  });
});

describe("eventIdFor", () => {
  it("is stable for the same release and ignores the repository name", () => {
    const a = expectEvent(classifyDelivery("release", releasePayload()));
    const renamed = { ...releasePayload(), repository: { id: 1001, full_name: "renamed/lib-a" } };
    const b = expectEvent(classifyDelivery("release", renamed));
    assert.equal(a.eventId, b.eventId, "repository.id, not full_name, identifies the repository");
  });

  it("is the same for `published` and a later `released` of the same release", () => {
    const published = expectEvent(classifyDelivery("release", releasePayload()));
    const released = expectEvent(classifyDelivery("release", releasePayload({}, "released")));
    assert.equal(published.eventId, released.eventId);
  });

  it("differs per release, per repository and per domain", () => {
    const base = eventIdFor(EventKind.Release, 1001n, 555n);
    assert.notEqual(base, eventIdFor(EventKind.Release, 1001n, 556n));
    assert.notEqual(base, eventIdFor(EventKind.Release, 1002n, 555n));
    assert.notEqual(base, eventIdFor(EventKind.Advisory, 1001n, "555"));
  });
});

describe("commitShaToBytes32", () => {
  it("left-aligns a 20-byte SHA in 32 bytes", () => {
    const sha = "0123456789abcdef0123456789abcdef01234567";
    assert.equal(commitShaToBytes32(sha), `0x${sha}${"00".repeat(12)}`);
  });

  it("is zero when there is no commit, and rejects bad SHAs", () => {
    assert.equal(commitShaToBytes32(undefined), `0x${"00".repeat(32)}`);
    assert.throws(() => commitShaToBytes32("main"));
    assert.throws(() => commitShaToBytes32("abc"));
  });
});

describe("occurredAt", () => {
  it("is taken from GitHub's published_at, so a delayed delivery keeps its real time", () => {
    const release = releasePayload({ published_at: "2026-12-04T10:00:00Z" });
    assert.equal(
      expectEvent(classifyDelivery("release", release)).occurredAt,
      Date.parse("2026-12-04T10:00:00Z") / 1000,
    );

    const advisory = {
      action: "published",
      repository_advisory: { ghsa_id: "GHSA-aaaa-bbbb-cccc", published_at: "2026-12-04T11:00:00Z" },
      repository,
    };
    assert.equal(
      expectEvent(classifyDelivery("repository_advisory", advisory)).occurredAt,
      Date.parse("2026-12-04T11:00:00Z") / 1000,
    );
  });

  it("is absent when the timestamp is missing or unparseable", () => {
    assert.equal(expectEvent(classifyDelivery("release", releasePayload())).occurredAt, undefined);
    assert.equal(
      expectEvent(classifyDelivery("release", releasePayload({ published_at: "yesterday-ish" }))).occurredAt,
      undefined,
    );
  });
});
