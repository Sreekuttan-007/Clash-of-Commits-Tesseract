import { connectorsForWallets } from "@rainbow-me/rainbowkit";
import { injectedWallet, metaMaskWallet } from "@rainbow-me/rainbowkit/wallets";
import { createConfig, http } from "wagmi";
import { defineChain } from "viem";
import type { Deployment } from "@/lib/deployment";
import { anvilWallet } from "./devWallet";

/** The wagmi config for a deployment: its chain, the demo wallet when local, and injected wallets. */
export function createAppConfig(deployment: Deployment) {
  const chain = defineChain({
    id: deployment.chainId,
    name: deployment.chainId === 31337 ? "Anvil (local)" : `Chain ${deployment.chainId}`,
    nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
    rpcUrls: { default: { http: [deployment.rpcUrl] } },
    blockExplorers: deployment.explorerUrl ? { default: { name: "Explorer", url: deployment.explorerUrl } } : undefined,
  });

  const devWallet = anvilWallet({
    rpcUrl: deployment.rpcUrl,
    chainId: deployment.chainId,
    accounts: deployment.accounts.map((a) => a.address),
  });

  const connectors = connectorsForWallets(
    [
      {
        groupName: deployment.demoMode ? "Demo" : "Wallets",
        wallets: deployment.demoMode ? [devWallet, metaMaskWallet, injectedWallet] : [metaMaskWallet, injectedWallet],
      },
    ],
    // No WalletConnect wallet is offered, so the project id is never used.
    { appName: "Kascade", projectId: "kascade-local" },
  );

  return createConfig({
    chains: [chain],
    connectors,
    transports: { [chain.id]: http(deployment.rpcUrl) },
    pollingInterval: 1_000,
  });
}
