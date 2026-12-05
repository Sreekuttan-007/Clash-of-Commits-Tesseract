import { ConnectButton } from "@rainbow-me/rainbowkit";
import { ArrowRight, FlaskConical, Wallet } from "lucide-react";
import { TYPED_ADDRESS_KEY } from "@/components/WalletMismatch";
import type { useAddressChain } from "@/hooks/useAddressChain";
import { ADDRESS_HEX_LENGTH } from "@/lib/chainProgress";
import { shortAddress } from "@/lib/format";
import { cn } from "@/lib/utils";

type AddressChain = ReturnType<typeof useAddressChain>;

/** The line under the address field: an error, the linked state, progress, or the invitation. */
function addressHint({ showError, ready, hex }: Pick<AddressChain, "showError" | "ready" | "hex">): string {
  if (showError) return "That is not a valid Ethereum address.";
  if (ready) return "Chain linked. Connect this wallet to continue.";
  if (hex > 0) return `${hex} of ${ADDRESS_HEX_LENGTH} characters linked`;
  return "Optional. Type or paste your address to link the chain.";
}

/** Optional address input that drives the block-chain animation; its hint is announced politely. */
export function AddressField({ chain }: { chain: AddressChain }) {
  return (
    <div>
      <label htmlFor="wallet-address" className="mb-1.5 block text-xs font-semibold text-fg">
        Wallet address
      </label>
      <input
        id="wallet-address"
        value={chain.address}
        onChange={(e) => chain.type(e.target.value)}
        onPaste={chain.paste}
        onBlur={chain.blur}
        placeholder="0x…"
        spellCheck={false}
        autoComplete="off"
        aria-invalid={chain.showError}
        aria-describedby="wallet-address-hint"
        className={cn(
          "h-11 w-full rounded-xl border bg-bg px-3.5 font-mono text-sm text-fg placeholder:text-muted/70",
          chain.showError ? "border-bad" : "border-line",
        )}
      />
      <p
        id="wallet-address-hint"
        className={cn("mt-1.5 text-xs", chain.showError ? "text-bad" : "text-muted")}
        aria-live="polite"
      >
        {addressHint(chain)}
      </p>
    </div>
  );
}

/** Remembers a valid typed address for this tab, so the app can warn if another wallet connects. */
function rememberTypedAddress(address: string, valid: boolean): void {
  try {
    if (valid) sessionStorage.setItem(TYPED_ADDRESS_KEY, address.trim());
    else sessionStorage.removeItem(TYPED_ADDRESS_KEY);
  } catch {
    // storage blocked: no mismatch warning, sign-in still works
  }
}

/** Opens the wallet picker. Always available: typing an address is optional and only plays the animation. */
export function ConnectWalletButton({ chain }: { chain: AddressChain }) {
  return (
    <ConnectButton.Custom>
      {({ openConnectModal, mounted }) => (
        <button
          type="button"
          onClick={() => {
            rememberTypedAddress(chain.address, chain.valid);
            openConnectModal();
          }}
          disabled={!mounted}
          className={cn(
            "flex h-12 w-full items-center justify-center gap-2.5 rounded-xl bg-cyan text-sm font-semibold text-bg shadow-sm transition-all hover:bg-cyan/90 disabled:opacity-45",
            chain.ready && "ring-4 ring-cyan/25",
          )}
        >
          <Wallet className="h-4 w-4" aria-hidden />
          {chain.ready ? `Connect ${shortAddress(chain.address.trim() as `0x${string}`)}` : "Connect wallet"}
          <ArrowRight className="h-4 w-4" aria-hidden />
        </button>
      )}
    </ConnectButton.Custom>
  );
}

/** Local demo only: plays the chain with the demo address, then signs in with the Anvil wallet. */
export function DemoSignIn({ busy, onStart }: { busy: boolean; onStart: () => void }) {
  return (
    <>
      <div className="flex items-center gap-3 text-xs text-muted" aria-hidden>
        <span className="h-px flex-1 bg-line" />
        or
        <span className="h-px flex-1 bg-line" />
      </div>
      <button
        type="button"
        onClick={onStart}
        disabled={busy}
        className="flex h-12 w-full items-center justify-center gap-2.5 rounded-xl border border-line bg-surface text-sm font-semibold text-fg transition-colors hover:bg-surface-2 disabled:opacity-50"
      >
        <FlaskConical className="h-4 w-4 text-cyan" aria-hidden />
        {busy ? "Linking the chain…" : "Continue with demo wallet"}
      </button>
      <p className="text-center text-xs text-muted">Local chain only. Switch personas inside the app.</p>
    </>
  );
}
