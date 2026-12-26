import type { Transport } from "viem";
import { createConfig, http, injected } from "wagmi";
import { type NetworkId, networks } from "@/wallet/networks";

const transports = Object.fromEntries(
  networks.map(({ id }) => [id, http(`/api/rpc/${id}`, { batch: { batchSize: 20 } })]),
) as Record<NetworkId, Transport>;

/**
 * Every request goes to this site's own server, which holds the Alchemy key.
 * Browser wallets announce themselves (EIP-6963); `injected` is for older ones.
 */
export const config = createConfig({
  chains: networks,
  connectors: [injected()],
  transports,
  batch: { multicall: false },
  ssr: true,
});

declare module "wagmi" {
  interface Register {
    config: typeof config;
  }
}
