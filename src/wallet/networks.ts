import {
  arbitrum,
  arbitrumSepolia,
  base,
  baseSepolia,
  mainnet,
  optimism,
  optimismSepolia,
  polygon,
  polygonAmoy,
  robinhood,
  robinhoodTestnet,
  sepolia,
} from "viem/chains";

const SOL = { symbol: "SOL", name: "Solana", decimals: 9 };
const SOLSCAN = { default: { name: "Solscan", url: "https://solscan.io" } };

/** Solana has nothing in common with the others inside. The app needs the same few things from it. */
const solana = { id: "solana", name: "Solana", nativeCurrency: SOL, blockExplorers: SOLSCAN, testnet: false } as const;
const solanaDevnet = { ...solana, id: "solana-devnet", name: "Solana Devnet", testnet: true } as const;

/** Every main network, next to the test network that goes with it. */
export const families = [
  { main: mainnet, test: sepolia },
  { main: base, test: baseSepolia },
  { main: arbitrum, test: arbitrumSepolia },
  { main: optimism, test: optimismSepolia },
  { main: polygon, test: polygonAmoy },
  { main: robinhood, test: robinhoodTestnet },
  { main: solana, test: solanaDevnet },
] as const;

type Family = (typeof families)[number];
export type Network = Family["main"] | Family["test"];
/** A number for networks that work like Ethereum, and a name for Solana. */
export type NetworkId = Network["id"];
export type SolanaId = Extract<NetworkId, string>;
export type EvmId = Exclude<NetworkId, string>;

export const networks: readonly Network[] = [...families.map(({ main }) => main), ...families.map(({ test }) => test)];

export const isSolana = (id: NetworkId): id is SolanaId => typeof id === "string";
export const evmNetworks = networks.filter((network): network is Extract<Network, { id: EvmId }> => !isSolana(network.id));

/** An account works on every network of its kind, and on none of the other kind. */
export type Kind = "evm" | "solana";
export const kindOf = (id: NetworkId): Kind => (isSolana(id) ? "solana" : "evm");

export function isNetworkId(id: unknown): id is NetworkId {
  return networks.some((network) => network.id === id);
}

/** For ids that come as text, such as those in an address of this site. */
export const readNetworkId = (text: string): NetworkId | null => networks.find(({ id }) => String(id) === text)?.id ?? null;

export function networkById(id: NetworkId): Network {
  return networks.find((network) => network.id === id)!;
}

export const namesOf = (ids: readonly NetworkId[]) => ids.map((id) => networkById(id).name).join(", ");

/** The network's own coin. Test networks call theirs "Sepolia Ether", but the network is already next to it. */
export function coinOf(id: NetworkId): { symbol: string; name: string; decimals: number } {
  const { symbol, name, decimals } = networkById(id).nativeCurrency;
  return { symbol, name: name.replace(/^(Arbitrum )?Sepolia /, ""), decimals };
}

export function isTestNetwork(id: NetworkId): boolean {
  return Boolean(networkById(id).testnet);
}

/** Where anybody can look a transaction or an NFT up. */
export function explorerPage(id: NetworkId, thing: { transaction: string } | { contract: string; tokenId: string }) {
  const { name, url } = networkById(id).blockExplorers.default;
  const path =
    "transaction" in thing
      ? `tx/${thing.transaction}`
      : isSolana(id)
        ? `token/${thing.contract}`
        : name === "Blockscout"
          ? `token/${thing.contract}/instance/${thing.tokenId}`
          : `nft/${thing.contract}/${thing.tokenId}`;
  return { name, url: `${url}/${path}${id === "solana-devnet" ? "?cluster=devnet" : ""}` };
}

/**
 * Real money stays out of reach unless whoever runs this app decides otherwise.
 * Next.js puts the value in the browser bundle when it builds.
 */
export const mainNetworksOpen = process.env.NEXT_PUBLIC_ALLOW_MAINNET === "true";

export function canSendOn(id: NetworkId): boolean {
  return mainNetworksOpen || isTestNetwork(id);
}
