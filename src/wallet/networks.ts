import { arbitrum, base, baseSepolia, mainnet, optimism, polygon, sepolia } from "viem/chains";

export const networks = [mainnet, base, arbitrum, optimism, polygon, sepolia, baseSepolia] as const;

export type Network = (typeof networks)[number];
export type NetworkId = Network["id"];

export function isNetworkId(id: number): id is NetworkId {
  return networks.some((network) => network.id === id);
}

export function networkById(id: NetworkId): Network {
  return networks.find((network) => network.id === id)!;
}

/** The network's own coin. Test networks call theirs "Sepolia Ether", but the network is already next to it. */
export function coinOf(id: NetworkId): { symbol: string; name: string; decimals: number } {
  const { symbol, name, decimals } = networkById(id).nativeCurrency;
  return { symbol, name: name.replace(/^Sepolia /, ""), decimals };
}

export function isTestNetwork(id: NetworkId): boolean {
  return Boolean(networkById(id).testnet);
}

/**
 * Real money stays out of reach unless whoever runs this app decides otherwise.
 * Next.js puts the value in the browser bundle when it builds.
 */
export const mainNetworksOpen = process.env.NEXT_PUBLIC_ALLOW_MAINNET === "true";

export function canSendOn(id: NetworkId): boolean {
  return mainNetworksOpen || isTestNetwork(id);
}
