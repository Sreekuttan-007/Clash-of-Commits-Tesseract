import { act, fireEvent, renderHook, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TxProvider } from "@/hooks/tx";
import { useGraphSelection } from "@/hooks/useGraphSelection";
import { useViewer } from "@/hooks/viewer";
import { type ActivityEntry, ActionKind, type Ecosystem, Status, StepKind } from "@/lib/domain";
import { rememberPr } from "@/lib/pr";
import { LIB_A, PROJECT_B, ecosystem } from "@/test-fixtures";
import { renderWithProviders } from "@/test-providers";
import { BlastRadiusPanel } from "./BlastRadiusPanel";
import { BountyBoard } from "./BountyBoard";
import { CommitmentActions } from "./CommitmentActions";
import { DemoPanel } from "./DemoPanel";
import { DetailPanel } from "./DetailPanel";
import { TxToasts } from "./TxToasts";

const CONTRIBUTOR = "0x976EA74026E726554dB657fA54763abd0C3a0aa9";
const MAINTAINER_B = "0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65";
const HASH = `0x${"ab".repeat(32)}` as const;

/** What the mocked wagmi hooks return; each test sets only what it needs. */
interface FakeChain {
  account: string | undefined;
  read: { data: unknown; isLoading: boolean; error: Error | null };
  simulate: ReturnType<typeof vi.fn>;
  write: ReturnType<typeof vi.fn>;
  receipt: ReturnType<typeof vi.fn>;
}
const chain = vi.hoisted((): FakeChain => ({
  account: undefined,
  read: { data: undefined, isLoading: false, error: null },
  simulate: vi.fn(),
  write: vi.fn(),
  receipt: vi.fn(),
}));
vi.mock("wagmi", () => ({
  useAccount: () => ({ address: chain.account }),
  useReadContract: () => chain.read,
  useWriteContract: () => ({ writeContractAsync: chain.write }),
  usePublicClient: () => ({ simulateContract: chain.simulate, waitForTransactionReceipt: chain.receipt }),
}));

const withTx = (ui: ReactNode) =>
  renderWithProviders(
    <TxProvider>
      {ui}
      <TxToasts />
    </TxProvider>,
  );

/** The viewer as the given account sees the fixture ecosystem. */
function viewerAs(account: string | undefined, eco: Ecosystem = ecosystem) {
  chain.account = account;
  return renderHook(() => useViewer(eco)).result.current;
}

const violations = async (container: HTMLElement) =>
  (await axe.run(container, { rules: { "color-contrast": { enabled: false } } })).violations.map((v) => v.id);

beforeEach(() => {
  chain.account = undefined;
  chain.read = { data: undefined, isLoading: false, error: null };
  chain.simulate.mockReset().mockResolvedValue({});
  chain.write.mockReset().mockResolvedValue(HASH);
  chain.receipt.mockReset().mockResolvedValue({ status: "success" });
  localStorage.clear();
});
afterEach(() => vi.unstubAllGlobals());

describe("transactions (TxProvider and TxToasts)", () => {
  const triggered: Ecosystem = {
    ...ecosystem,
    commitments: [{ ...ecosystem.commitments[0]!, status: Status.Triggered }],
  };

  it("simulates, sends, confirms, and announces each stage", async () => {
    const viewer = viewerAs(CONTRIBUTOR, triggered);
    withTx(<CommitmentActions commitment={triggered.commitments[0]!} viewer={viewer} />);
    const input = screen.getByRole("textbox", { name: "Pull request URL for commitment 0" });
    const submit = screen.getByRole("button", { name: /Submit PR/ });
    expect(submit).toBeDisabled();
    await userEvent.type(input, "javascript:alert(1)");
    expect(submit).toBeDisabled(); // only http(s) links
    await userEvent.clear(input);
    await userEvent.type(input, "https://github.com/acme/project-b/pull/7");
    await userEvent.click(submit);

    await waitFor(() => expect(screen.getByTestId("tx-live-region")).toHaveTextContent("confirmed"));
    expect(chain.simulate).toHaveBeenCalledWith(
      expect.objectContaining({ functionName: "submitFix", account: CONTRIBUTOR }),
    );
    expect(chain.write).toHaveBeenCalledWith(expect.objectContaining({ functionName: "submitFix" }));
    expect(screen.getByText("Confirmed")).toBeVisible();
  });

  it("keeps a failure on screen with its reason until dismissed", async () => {
    chain.simulate.mockRejectedValue(new Error("The fix was already submitted"));
    const viewer = viewerAs(CONTRIBUTOR, triggered);
    withTx(<CommitmentActions commitment={triggered.commitments[0]!} viewer={viewer} />);
    await userEvent.type(screen.getByRole("textbox"), "https://github.com/acme/project-b/pull/7");
    await userEvent.click(screen.getByRole("button", { name: /Submit PR/ }));

    await waitFor(() => expect(screen.getByTestId("tx-live-region")).toHaveTextContent("failed"));
    expect(chain.write).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: /Dismiss/ }));
    expect(screen.queryByText("Submit PR for #0", { selector: "p" })).toBeNull();
  });

  it("treats a reverted receipt as a failure", async () => {
    chain.receipt.mockResolvedValue({ status: "reverted" });
    const viewer = viewerAs(CONTRIBUTOR, triggered);
    withTx(<CommitmentActions commitment={triggered.commitments[0]!} viewer={viewer} />);
    await userEvent.type(screen.getByRole("textbox"), "https://github.com/acme/project-b/pull/7");
    await userEvent.click(screen.getByRole("button", { name: /Submit PR/ }));
    await waitFor(() => expect(screen.getByTestId("tx-live-region")).toHaveTextContent("failed"));
  });
});

describe("CommitmentActions: reviewing a fix", () => {
  const submitted = { ...ecosystem.commitments[0]!, status: Status.Submitted, beneficiary: CONTRIBUTOR } as const;
  const eco: Ecosystem = { ...ecosystem, commitments: [submitted] };

  it("lets the approving project's maintainer approve or reject", async () => {
    withTx(<CommitmentActions commitment={submitted} viewer={viewerAs(MAINTAINER_B, eco)} />);
    await userEvent.click(screen.getByRole("button", { name: /Approve/ }));
    await waitFor(() => expect(chain.write).toHaveBeenCalledWith(expect.objectContaining({ functionName: "approve" })));
    expect(screen.getByRole("button", { name: /Reject/ })).toBeEnabled();
  });

  it("tells anyone else who is expected to review", () => {
    withTx(<CommitmentActions commitment={submitted} viewer={viewerAs(CONTRIBUTOR, eco)} />);
    expect(screen.getByText(/Waiting for a maintainer of acme\/project-b/)).toBeVisible();
    expect(screen.queryByRole("button", { name: /Approve/ })).toBeNull();
  });

  it("lets a funder cancel an open commitment and refund an expired one", async () => {
    const open = ecosystem.commitments[0]!;
    const { unmount } = withTx(<CommitmentActions commitment={open} viewer={viewerAs(MAINTAINER_B)} />);
    await userEvent.click(screen.getByRole("button", { name: /Cancel and refund/ }));
    await waitFor(() => expect(chain.write).toHaveBeenCalledWith(expect.objectContaining({ functionName: "cancel" })));
    unmount();
    const expired = { ...open, status: Status.Triggered, expiry: 1 };
    withTx(<CommitmentActions commitment={expired} viewer={viewerAs(MAINTAINER_B)} />);
    expect(screen.getByRole("button", { name: /Refund after expiry/ })).toBeEnabled();
  });
});

describe("BountyBoard", () => {
  const eco: Ecosystem = {
    ...ecosystem,
    commitments: [
      { ...ecosystem.commitments[0]!, status: Status.Submitted, beneficiary: CONTRIBUTOR },
      { ...ecosystem.commitments[1]!, status: Status.Open },
    ],
  };
  /** A FixSubmitted event for bounty 0, whose PR this browser remembers. */
  const submittedActivity = () => {
    const prRef = rememberPr("https://github.com/acme/project-b/pull/7");
    return [{ name: "FixSubmitted", args: { id: 0n, prRef } } as unknown as ActivityEntry];
  };

  it("lists open bounties with their claimant and PR link, and withdraws the balance", async () => {
    chain.read = { data: 2n * 10n ** 18n, isLoading: false, error: null };
    const { container } = withTx(
      <BountyBoard ecosystem={eco} activity={submittedActivity()} viewer={viewerAs(CONTRIBUTOR, eco)} />,
    );
    const bounty = screen.getByRole("article", { name: "Bounty 0" });
    expect(bounty).toHaveTextContent("claimant 0x976E");
    expect(within(bounty).getByRole("link", { name: /pull\/7/ })).toHaveAttribute("rel", "noreferrer noopener");
    expect(screen.queryByRole("article", { name: "Bounty 1" })).toBeNull(); // not triggered yet
    expect(screen.getByText("2 ETH")).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: /Withdraw/ }));
    await waitFor(() =>
      expect(chain.write).toHaveBeenCalledWith(expect.objectContaining({ functionName: "withdraw" })),
    );
    expect(await violations(container)).toEqual([]);
  });

  it("explains an empty board and shows subscriptions waiting for the viewer", () => {
    const pending: Ecosystem = {
      ...ecosystem,
      commitments: [{ ...ecosystem.commitments[0]!, status: Status.PendingApproval }],
    };
    chain.read = { data: 0n, isLoading: false, error: null };
    withTx(
      <BountyBoard
        ecosystem={pending}
        activity={[]}
        viewer={viewerAs("0x90F79bf6EB2c4f870365E785982E1f101E93b906", pending)}
      />,
    );
    expect(screen.getByText(/No bounty is open/)).toBeVisible();
    expect(screen.getByText("Subscriptions awaiting your approval")).toBeVisible();
    expect(screen.getByRole("button", { name: /Withdraw/ })).toBeDisabled();
  });
});

describe("BlastRadiusPanel", () => {
  const steps = [
    { id: 0n, depth: 0, kind: StepKind.Triggered, reason: 0, amount: 10n ** 18n },
    { id: 0n, depth: 0, kind: StepKind.Executed, reason: 0, amount: 10n ** 18n },
    { id: 1n, depth: 1, kind: StepKind.Skipped, reason: 1, amount: 0n },
  ];

  it("shows the contract's answer, highlights it on the graph, and plays it", async () => {
    chain.read = { data: [steps, 10n ** 18n], isLoading: false, error: null };
    const onAffected = vi.fn();
    const onPlay = vi.fn();
    const { container } = renderWithProviders(
      <BlastRadiusPanel ecosystem={ecosystem} onAffectedChange={onAffected} onPlay={onPlay} />,
    );
    expect(screen.getByText(/would move across/)).toHaveTextContent("1 ETH would move across 1 payouts");
    expect(screen.getByRole("list", { name: "Cascade order" }).children).toHaveLength(3);
    expect(onAffected).toHaveBeenLastCalledWith(new Set([0]), new Set([PROJECT_B]));
    await userEvent.click(screen.getByRole("button", { name: "Play cascade" }));
    expect(onPlay).toHaveBeenCalledWith(expect.objectContaining({ mode: "preview", sourceProjectId: LIB_A }));
    fireEvent.change(screen.getByLabelText("Event"), { target: { value: "1" } });
    expect(screen.getByLabelText("Event")).toHaveValue("1");
    expect(await violations(container)).toEqual([]);
  });

  it("reports an error, an empty result, and loading", () => {
    chain.read = { data: undefined, isLoading: false, error: new Error("execution reverted\nmore") };
    const failed = renderWithProviders(<BlastRadiusPanel ecosystem={ecosystem} onAffectedChange={vi.fn()} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Could not read the preview: execution reverted");
    failed.unmount();
    chain.read = { data: [[], 0n], isLoading: false, error: null };
    renderWithProviders(<BlastRadiusPanel ecosystem={ecosystem} onAffectedChange={vi.fn()} />);
    expect(screen.getByText(/Nothing is subscribed/)).toBeVisible();
  });
});

describe("DemoPanel", () => {
  it("sends a signed webhook through the relayer and shows the queue", async () => {
    const fetchMock = vi.fn(async (url: string) => ({
      ok: true,
      json: async () =>
        url.endsWith("/deliveries")
          ? { deliveries: [{ deliveryId: "d1", eventName: "release", status: "done", detail: null }], counts: {} }
          : { status: 202 },
    }));
    vi.stubGlobal("fetch", fetchMock);
    withTx(<DemoPanel />);
    expect(await screen.findByText("done")).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: /Publish critical release/ }));
    await waitFor(() => expect(screen.getByTestId("tx-live-region")).toHaveTextContent("critical release webhook"));
    expect(fetchMock).toHaveBeenCalledWith(
      "http://relayer.test/dev/simulate",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("says so when the relayer is unreachable", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Promise.reject(new Error("offline"))),
    );
    withTx(<DemoPanel />);
    expect(await screen.findByText(/Relayer unreachable/)).toBeVisible();
  });
});

describe("DetailPanel", () => {
  it("describes a project, then a commitment, and closes on request", async () => {
    const onClose = vi.fn();
    const viewer = viewerAs(undefined);
    const project = withTx(
      <DetailPanel nodeId={`p:${PROJECT_B}`} ecosystem={ecosystem} viewer={viewer} onClose={onClose} />,
    );
    expect(screen.getByRole("dialog", { name: "acme/project-b" })).toBeVisible();
    project.unmount();
    withTx(<DetailPanel nodeId="c:1" ecosystem={ecosystem} viewer={viewer} onClose={onClose} />);
    const dialog = screen.getByRole("dialog", { name: "Commitment #1" });
    expect(dialog).toHaveTextContent("commitment #0 pays out");
    await userEvent.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalled();
  });

  it("stays closed for a node that no longer exists", () => {
    withTx(<DetailPanel nodeId="c:99" ecosystem={ecosystem} viewer={viewerAs(undefined)} onClose={vi.fn()} />);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("useGraphSelection", () => {
  it("selects, opens and closes the panel, and records the blast radius", () => {
    const { result } = renderHook(() => useGraphSelection());
    act(() => result.current.setSelected("p:x"));
    expect(result.current.selection.node).toBe("p:x");
    expect(result.current.panelNode).toBeUndefined();
    act(() => result.current.openPanel("c:1"));
    expect(result.current.panelNode).toBe("c:1");
    act(() => result.current.onAffected(new Set([1]), new Set(["p"])));
    expect(result.current.selection.affectedCommitments).toEqual(new Set([1]));
    act(() => result.current.closePanel());
    expect(result.current.panelNode).toBeUndefined();
  });
});

describe("useViewer", () => {
  it("knows what the connected account maintains, funds and may approve", () => {
    const patch = { ...ecosystem.commitments[0]!, action: ActionKind.PatchBounty, projectId: PROJECT_B, source: LIB_A };
    const libA = viewerAs("0x90F79bf6EB2c4f870365E785982E1f101E93b906");
    expect(libA.maintainedProjects.map((p) => p.name)).toEqual(["acme/lib-a"]);
    expect(libA.canApprove(patch)).toBe(true); // a patch bounty is approved upstream
    expect(libA.canApproveSubscription(ecosystem.commitments[0]!)).toBe(true);
    const funder = viewerAs(MAINTAINER_B);
    expect(funder.isFunder(ecosystem.commitments[0]!)).toBe(true);
    expect(funder.canApproveSubscription(ecosystem.commitments[1]!)).toBe(true); // gate is the parent's owner
    expect(viewerAs(undefined).maintainedProjects).toEqual([]);
  });
});
