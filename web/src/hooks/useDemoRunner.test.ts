import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ADVISORY_TRACK, RELEASE_TRACK, type DemoStep } from "@/lib/demoScript";
import { useDemoRunner } from "./useDemoRunner";

const CONTRIBUTOR = "0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65";
const MAINTAINER_B = "0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc";

const m = vi.hoisted(() => ({
  run: vi.fn(() => Promise.resolve()),
  notify: vi.fn(),
  select: vi.fn(),
  simulateWebhook: vi.fn(() => Promise.resolve()),
  resetDemo: vi.fn(() => Promise.resolve()),
  invalidateQueries: vi.fn(() => Promise.resolve()),
}));
vi.mock("@/hooks/tx", () => ({ useTx: () => ({ run: m.run, notify: m.notify }) }));
vi.mock("@/wallet/devWallet", () => ({ devWalletControl: { select: m.select } }));
vi.mock("@/lib/relayer", () => ({ simulateWebhook: m.simulateWebhook, resetDemo: m.resetDemo }));
vi.mock("@/lib/pr", () => ({ rememberPr: () => "0xhash" }));
vi.mock("@tanstack/react-query", () => ({ useQueryClient: () => ({ invalidateQueries: m.invalidateQueries }) }));
vi.mock("@/hooks/deployment", () => ({
  useDeployment: () => ({
    relayerUrl: "http://relayer",
    accounts: [
      { label: "Contributor", address: CONTRIBUTOR },
      { label: "project-b maintainer", address: MAINTAINER_B },
    ],
  }),
  useContracts: () => ({
    engine: { address: "0xengine" },
    approval: { address: "0xapproval" },
    vault: { address: "0xvault" },
  }),
}));

const step = (track: typeof RELEASE_TRACK, id: string): DemoStep => track.steps.find((s) => s.id === id)!;

function setup(playPreview = () => true) {
  const hooks = { playPreview: vi.fn(playPreview), beforeRun: vi.fn(), afterReset: vi.fn() };
  return { hooks, result: renderHook(() => useDemoRunner(hooks)).result };
}

beforeEach(() => vi.clearAllMocks());

describe("useDemoRunner", () => {
  it("acknowledges the tour, and the preview only once it actually played", async () => {
    const { result, hooks } = setup(() => false);
    await act(() => result.current.run(step(RELEASE_TRACK, "tour")));
    await act(() => result.current.run(step(RELEASE_TRACK, "preview")));
    expect(hooks.beforeRun).toHaveBeenCalledTimes(2);
    expect([...result.current.acknowledged]).toEqual(["tour"]);
  });

  it("sends the signed webhook for the step's event and says so", async () => {
    const { result } = setup();
    await act(() => result.current.run(step(ADVISORY_TRACK, "advisory")));
    expect(m.simulateWebhook).toHaveBeenCalledWith("http://relayer", "advisory");
    expect(m.notify).toHaveBeenCalledWith(expect.stringContaining("security advisory"));
  });

  it("acts as the step's persona: submit, approve and withdraw", async () => {
    const { result } = setup();
    await act(() => result.current.run(step(RELEASE_TRACK, "pr-b")));
    expect(m.select).toHaveBeenLastCalledWith(CONTRIBUTOR);
    expect(m.run).toHaveBeenLastCalledWith(
      expect.any(String),
      expect.objectContaining({ address: "0xengine", functionName: "submitFix", args: [0n, "0xhash"] }),
      { account: CONTRIBUTOR },
    );

    await act(() => result.current.run(step(RELEASE_TRACK, "approve-b")));
    expect(m.run).toHaveBeenLastCalledWith(
      expect.any(String),
      expect.objectContaining({ address: "0xapproval", functionName: "approve", args: [0n] }),
      { account: MAINTAINER_B },
    );

    await act(() => result.current.run(step(RELEASE_TRACK, "withdraw")));
    expect(m.run).toHaveBeenLastCalledWith(expect.any(String), expect.objectContaining({ functionName: "withdraw" }), {
      account: CONTRIBUTOR,
    });
    expect(result.current.running).toBeUndefined();
  });

  it("announces a failed webhook, and leaves transaction failures to their toast", async () => {
    const { result } = setup();
    m.simulateWebhook.mockRejectedValueOnce(new Error("The relayer answered 404."));
    await act(() => result.current.run(step(RELEASE_TRACK, "release")));
    expect(m.notify).toHaveBeenCalledWith("The relayer answered 404.");

    m.notify.mockClear();
    m.run.mockRejectedValueOnce(new Error("reverted"));
    await act(() => result.current.run(step(RELEASE_TRACK, "pr-b")));
    expect(m.notify).not.toHaveBeenCalled();
  });

  it("sends nothing, and says why, for a persona the deployment lacks", async () => {
    const { result } = setup();
    await act(() => result.current.run(step(RELEASE_TRACK, "approve-c")));
    expect(m.run).not.toHaveBeenCalled();
    expect(m.notify).toHaveBeenCalledWith('No demo account named "project-c maintainer".');
    expect(result.current.running).toBeUndefined();
  });

  it("resets the chain, forgets acknowledged steps and refreshes everything", async () => {
    const { result, hooks } = setup();
    await act(() => result.current.run(step(RELEASE_TRACK, "tour")));
    await act(() => result.current.reset());
    expect(m.resetDemo).toHaveBeenCalledWith("http://relayer");
    expect(result.current.acknowledged.size).toBe(0);
    expect(hooks.afterReset).toHaveBeenCalledOnce();
    expect(m.invalidateQueries).toHaveBeenCalledOnce();
  });

  it("announces a failed reset and keeps the current progress", async () => {
    const { result, hooks } = setup();
    await act(() => result.current.run(step(RELEASE_TRACK, "tour")));
    m.resetDemo.mockRejectedValueOnce(new Error("The relayer could not reset the demo (HTTP 501)."));
    await act(() => result.current.reset());
    expect(m.notify).toHaveBeenCalledWith("The relayer could not reset the demo (HTTP 501).");
    expect(result.current.acknowledged.has("tour")).toBe(true);
    expect(hooks.afterReset).not.toHaveBeenCalled();
  });
});
