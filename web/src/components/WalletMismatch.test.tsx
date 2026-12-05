import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TYPED_ADDRESS_KEY, WalletMismatch } from "./WalletMismatch";

const CONNECTED = "0x90F79bf6EB2c4f870365E785982E1f101E93b906";
vi.mock("wagmi", () => ({ useAccount: () => ({ address: CONNECTED }) }));

beforeEach(() => sessionStorage.clear());

describe("WalletMismatch", () => {
  it("stays hidden when nothing was typed or the addresses match", () => {
    const { container, unmount } = render(<WalletMismatch />);
    expect(container).toBeEmptyDOMElement();
    unmount();
    sessionStorage.setItem(TYPED_ADDRESS_KEY, CONNECTED.toLowerCase());
    expect(render(<WalletMismatch />).container).toBeEmptyDOMElement();
  });

  it("warns about a different wallet and can be dismissed for the tab", async () => {
    sessionStorage.setItem(TYPED_ADDRESS_KEY, "0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65");
    render(<WalletMismatch />);
    expect(screen.getByRole("status")).toHaveTextContent("not the address you typed");
    await userEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByRole("status")).toBeNull();
    expect(sessionStorage.getItem(TYPED_ADDRESS_KEY)).toBeNull();
  });
});
