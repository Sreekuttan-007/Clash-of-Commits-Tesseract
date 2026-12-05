import { describe, expect, it } from "vitest";
import type { ActivityEntry } from "@/hooks/activity";
import { ecosystem } from "@/test-fixtures";
import {
  ADVISORY_TRACK,
  DEMO,
  RELEASE_TRACK,
  TRACKS,
  chainHasMoved,
  trackProgress,
  type DemoState,
} from "./demoScript";
import { Status, type Ecosystem } from "./domain";

/** The seeded ecosystem with five Open commitments, statuses overridable by id. */
function seeded(statuses: Partial<Record<number, Status>> = {}): Ecosystem {
  const base = ecosystem.commitments[0]!;
  return {
    ...ecosystem,
    commitments: [0, 1, 2, 3, 4].map((id) => ({ ...base, id, status: statuses[id] ?? Status.Open })),
  };
}
const state = (over: Partial<DemoState> = {}): DemoState => ({
  ecosystem: seeded(),
  activity: [],
  acknowledged: new Set(),
  ...over,
});

describe("trackProgress", () => {
  it("starts the release track at the tour", () => {
    const progress = trackProgress(RELEASE_TRACK, state());
    expect(progress.next?.id).toBe("tour");
    expect(progress.done.every((d) => !d)).toBe(true);
  });

  it("follows the chain: a triggered bounty means the release step happened", () => {
    const progress = trackProgress(
      RELEASE_TRACK,
      state({
        acknowledged: new Set(["tour", "preview"]),
        ecosystem: seeded({ [DEMO.migrationBountyB]: Status.Triggered }),
      }),
    );
    expect(progress.done.slice(0, 3)).toEqual([true, true, true]);
    expect(progress.next?.id).toBe("pr-b");
  });

  it("counts later states as having passed earlier ones", () => {
    const s = state({ ecosystem: seeded({ [DEMO.migrationBountyB]: Status.Executed }) });
    const ids = RELEASE_TRACK.steps.filter((step) => step.done(s)).map((step) => step.id);
    expect(ids).toEqual(["release", "pr-b", "approve-b"]);
  });

  it("finishes the release track once the contributor has withdrawn", () => {
    const withdrawn = { name: "Withdrawn" } as ActivityEntry;
    const s = state({
      acknowledged: new Set(["tour", "preview"]),
      ecosystem: seeded({ [DEMO.migrationBountyB]: Status.Executed, [DEMO.migrationBountyC]: Status.Executed }),
      activity: [withdrawn],
    });
    expect(trackProgress(RELEASE_TRACK, s)).toMatchObject({ finished: true, next: undefined });
  });

  it("walks the advisory track through the patch bounty", () => {
    expect(trackProgress(ADVISORY_TRACK, state()).next?.id).toBe("advisory");
    const paid = state({ ecosystem: seeded({ [DEMO.patchBounty]: Status.Executed }) });
    expect(trackProgress(ADVISORY_TRACK, paid).finished).toBe(true);
  });

  it("treats a missing ecosystem as nothing done yet", () => {
    expect(trackProgress(ADVISORY_TRACK, state({ ecosystem: undefined })).next?.id).toBe("advisory");
  });
});

describe("chainHasMoved", () => {
  it("is false on the seeded chain and true once anything fired", () => {
    expect(chainHasMoved(state())).toBe(false);
    expect(chainHasMoved(state({ ecosystem: seeded({ [DEMO.grantFromB]: Status.PendingApproval }) }))).toBe(false);
    expect(chainHasMoved(state({ ecosystem: seeded({ [DEMO.grantFromB]: Status.Paused }) }))).toBe(true);
  });
});

describe("the script", () => {
  it("gives every step a talk track and a unique id", () => {
    const steps = TRACKS.flatMap((t) => t.steps);
    expect(new Set(steps.map((s) => s.id)).size).toBe(steps.length);
    expect(steps.every((s) => s.say.length > 40)).toBe(true);
  });
});
