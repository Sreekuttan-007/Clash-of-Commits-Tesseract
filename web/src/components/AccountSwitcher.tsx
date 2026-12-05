import { useAccount } from "wagmi";
import { Label, Select } from "@/components/ui/form";
import { useDeployment } from "@/hooks/deployment";
import { shortAddress } from "@/lib/format";
import { devWalletControl } from "@/wallet/devWallet";

/** Demo only: act as any persona by switching the Anvil account that signs. */
export function AccountSwitcher() {
  const { accounts } = useDeployment();
  const { address, connector } = useAccount();
  if (connector?.id !== "kascade-dev") return null;

  return (
    <div className="flex items-center gap-2">
      <Label htmlFor="persona" className="mb-0 whitespace-nowrap text-xs text-muted">
        Act as
      </Label>
      <Select
        id="persona"
        value={address ?? ""}
        onChange={(e) => devWalletControl.select(e.target.value as `0x${string}`)}
      >
        {accounts.map((a) => (
          <option key={a.address} value={a.address}>
            {a.label} ({shortAddress(a.address)})
          </option>
        ))}
      </Select>
    </div>
  );
}
