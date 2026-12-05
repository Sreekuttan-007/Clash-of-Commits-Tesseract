import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ActionKind, TriggerKind } from "@/lib/domain";
import { LIB_A, PROJECT_B, PROJECT_C, ecosystem, projects } from "@/test-fixtures";
import { defaultExpiry, minExpiry, useCommitmentForm } from "./useCommitmentForm";

const CONDITION = "0x2279B7A0a67DB372996a5FaB50D91eAA73d2eBe6";
const inputs = (maintained = projects.filter((p) => p.id === PROJECT_B)) => ({
  projects,
  commitments: ecosystem.commitments,
  maintainedProjects: maintained,
  dependenciesOf: (id: string) => (id === PROJECT_B || id === PROJECT_C ? projects.filter((p) => p.id === LIB_A) : []),
  conditionAddress: CONDITION as `0x${string}`,
});

describe("useCommitmentForm", () => {
  it("starts from the first maintained project and its upstream, with a valid call", () => {
    const { result } = renderHook(() => useCommitmentForm(inputs()));
    expect(result.current.form.ownerId).toBe(PROJECT_B);
    expect(result.current.form.upstreamId).toBe(LIB_A);
    expect(result.current.built.ok).toBe(true);
    expect(result.current.sentence).toMatch(/lib-a/);
  });

  it("falls back to valid choices when the owner changes, and defaults the grant payee", () => {
    const { result } = renderHook(() => useCommitmentForm(inputs(projects.filter((p) => p.id !== LIB_A))));
    act(() => {
      result.current.set("ownerId", "0xnot-mine");
      result.current.set("action", ActionKind.Grant);
    });
    expect(result.current.form.ownerId).toBe(PROJECT_B);
    expect(result.current.form.payeeId).toBe(LIB_A);
  });

  it("names the parent in the preview when following another commitment", () => {
    const { result } = renderHook(() => useCommitmentForm(inputs()));
    act(() => {
      result.current.set("trigger", TriggerKind.CommitmentExecuted);
    });
    expect(result.current.sentence).toMatch(/#\?/);
    act(() => {
      result.current.set("parentId", "0");
    });
    expect(result.current.sentence).toMatch(/#0/);
    expect(result.current.followable.length).toBeGreaterThan(0);
  });

  it("defaults expiry to 30 days out and never allows today", () => {
    const day = 86_400_000;
    expect(new Date(defaultExpiry()).getTime() - Date.now()).toBeGreaterThan(29 * day);
    expect(new Date(minExpiry()).getTime()).toBeGreaterThan(Date.now() - day);
  });
});
