import { fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import axe from "axe-core";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, type Mock, vi } from "vitest";
import { TxProvider } from "@/hooks/tx";
import { renderWithProviders } from "@/test-providers";
import { App } from "./App";

const DEMO = "0x976EA74026E726554dB657fA54763abd0C3a0aa9";

/** The wallet as wagmi reports it, and what the app asked of it. */
interface FakeWallet {
  status: "disconnected" | "reconnecting" | "connected";
  connect: Mock<(args: unknown) => void>;
  openModal: Mock<() => void>;
}
const wallet = vi.hoisted((): FakeWallet => ({ status: "disconnected", connect: vi.fn(), openModal: vi.fn() }));
vi.mock("wagmi", () => ({
  useAccount: () => ({
    status: wallet.status,
    isConnected: wallet.status === "connected",
    address: wallet.status === "connected" ? DEMO : undefined,
    connector: wallet.status === "connected" ? { id: "kascade-dev" } : undefined,
  }),
  useConnect: () => ({ connect: wallet.connect, connectors: [{ id: "kascade-dev" }], isPending: false }),
  usePublicClient: () => ({
    getLogs: async () => [],
    getBlock: async () => ({ timestamp: 0n }),
    readContract: async () => 0n,
  }),
  useReadContract: () => ({ data: undefined, isLoading: false, error: null }),
  useWatchContractEvent: () => undefined,
  useWriteContract: () => ({ writeContractAsync: vi.fn() }),
  useDisconnect: () => ({ disconnect: vi.fn() }),
}));
vi.mock("@rainbow-me/rainbowkit", () => {
  const ConnectButton = () => <button type="button">Account</button>;
  ConnectButton.Custom = ({
    children,
  }: {
    children: (p: { openConnectModal: () => void; mounted: boolean }) => ReactNode;
  }) => children({ openConnectModal: wallet.openModal, mounted: true });
  return { ConnectButton };
});

const renderApp = () =>
  renderWithProviders(
    <TxProvider>
      <App />
    </TxProvider>,
  );

beforeEach(() => {
  wallet.status = "disconnected";
  wallet.connect.mockReset();
  wallet.openModal.mockReset();
  // Reduced motion: the chain links at once, so the demo sign-in completes without waiting.
  vi.stubGlobal("matchMedia", (q: string) => ({
    matches: q.includes("reduce"),
    addEventListener() {},
    removeEventListener() {},
  }));
  sessionStorage.clear();
  // jsdom has no WebGL: the sign-in page then skips its 3D scene, as a browser without WebGL would.
  HTMLCanvasElement.prototype.getContext = () => null;
});

describe("sign-in", () => {
  it("shows nothing while a remembered wallet reconnects", () => {
    wallet.status = "reconnecting";
    const { container } = renderApp();
    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull();
  });

  it("links the chain as an address is typed, and validates it", async () => {
    const { container } = renderApp();
    expect(screen.getByRole("heading", { name: "Sign in to Kascade" })).toBeVisible();
    const field = screen.getByLabelText("Wallet address");
    await userEvent.type(field, "0x976E");
    expect(screen.getByText(/of 40 characters linked/)).toBeVisible();
    fireEvent.change(field, { target: { value: "0xnot-an-address-at-all-but-long-enough-to-check" } });
    fireEvent.blur(field);
    expect(screen.getByText("That is not a valid Ethereum address.")).toBeVisible();
    expect(field).toHaveAttribute("aria-invalid", "true");
    const results = await axe.run(container, { rules: { "color-contrast": { enabled: false } } });
    expect(results.violations.map((v) => v.id)).toEqual([]);
  });

  it("remembers a valid typed address before opening the wallet picker", async () => {
    renderApp();
    fireEvent.change(screen.getByLabelText("Wallet address"), { target: { value: DEMO } });
    await waitFor(() => expect(screen.getByRole("button", { name: /Connect 0x976E/ })).toBeVisible());
    await userEvent.click(screen.getByRole("button", { name: /Connect 0x976E/ }));
    expect(wallet.openModal).toHaveBeenCalled();
    expect(sessionStorage.length).toBe(1);
  });

  it("signs in with the demo wallet once its address has linked", async () => {
    renderApp();
    await userEvent.click(screen.getByRole("button", { name: "Continue with demo wallet" }));
    await waitFor(() => expect(wallet.connect).toHaveBeenCalledWith({ connector: { id: "kascade-dev" } }));
  });
});

describe("workspace", () => {
  it("opens on the ecosystem and moves between every tab", { timeout: 30_000 }, async () => {
    wallet.status = "connected";
    renderApp();
    const hero = await screen.findByRole(
      "heading",
      { name: "One release falls, and the funding follows." },
      { timeout: 15_000 },
    );
    expect(hero).toBeVisible();
    expect(screen.getByRole("complementary", { name: "Tools" })).toBeVisible();
    expect(screen.getByRole("region", { name: "Guided demo" })).toBeVisible();
    expect(screen.getByLabelText("Act as")).toBeVisible();

    await userEvent.click(screen.getAllByRole("tab", { name: /Create/ })[0]!);
    expect(await screen.findByText("Create a commitment")).toBeVisible();
    await userEvent.click(screen.getAllByRole("tab", { name: /Bounty board/ })[0]!);
    expect(await screen.findByText(/No bounty is open/)).toBeVisible();
    await userEvent.click(screen.getAllByRole("tab", { name: /Activity/ })[0]!);
    expect(screen.queryByRole("region", { name: "Guided demo" })).toBeVisible();
  });
});
