import { type Address, addressKey, kindOfAddress, toAddress } from "./address";
import { isSolana, isTestNetwork, kindOf, type NetworkId, readNetworkId } from "./networks";
import type { Token } from "./token";

/** What tells one NFT from every other. */
export type NftRef = {
  chainId: NetworkId;
  /** On Solana every NFT has an address of its own. */
  contract: Address;
  /** A whole number of up to 78 digits, as text. On Solana always ONLY_ONE. */
  tokenId: string;
};

/** The number of an NFT that needs none. */
export const ONLY_ONE = "0";

/** The first two are contracts on networks like Ethereum, the others are kinds on Solana. */
export const STANDARDS = ["ERC-721", "ERC-1155", "NFT", "Programmable NFT", "Core NFT", "Compressed NFT"] as const;

/** Addresses from picture.ts. */
export type Picture = { small: string; large: string };

export type Nft = NftRef & {
  name: string;
  collection: string;
  /** Solana only: the address of the collection, or null if there is none. Elsewhere that is the contract. */
  group?: Address | null;
  standard: (typeof STANDARDS)[number];
  /** How many this wallet has, as text. Only ERC-1155 can have more than one. */
  balance: string;
  description: string | null;
  traits: { name: string; value: string }[];
  /** Null when there is none, or none that we can show safely. */
  picture: Picture | null;
  /** Alchemy keeps a list of contracts that send NFTs to people who never asked for them. For Solana it is a guess. */
  isSpam: boolean;
};

/** What a transfer remembers of an NFT. */
export type MovedNft = Pick<Nft, "tokenId" | "standard" | "name" | "collection" | "picture" | "isSpam">;

export const movedNft = ({ tokenId, standard, name, collection, picture, isSpam }: Nft): MovedNft => ({
  tokenId,
  standard,
  name,
  collection,
  picture,
  isSpam,
});

/** Its contract, in the form of a token that has no decimals. Transfers are the same for both that way. */
export const contractAsToken = ({ chainId, contract, name, collection, balance }: Nft): Token => ({
  chainId,
  address: contract,
  symbol: collection,
  name,
  decimals: 0,
  balance: BigInt(balance),
  price: null,
  logo: null,
});

/** The NFT that moves, with everything that tells it from others. Null if it is a token. */
export const nftIn = ({ token, nft }: { token: Pick<Token, "chainId" | "address">; nft?: MovedNft }): (NftRef & MovedNft) | null =>
  nft && token.address ? { chainId: token.chainId, contract: token.address, ...nft } : null;

export type NftPage = {
  nfts: Nft[];
  /** What to ask for next. Null when this was everything. */
  next: string | null;
  /** Networks that could not be read. */
  unavailable: NetworkId[];
  /** Networks where Core and compressed NFTs could not be read, but the others could. */
  partial: NetworkId[];
};

export const collectionKey = ({ chainId, contract, group }: Pick<Nft, "chainId" | "contract" | "group">) =>
  `${chainId}:${group === null ? "none" : addressKey(group ?? contract)}`;

export const nftKey = ({ chainId, contract, tokenId }: NftRef) => `${chainId}:${addressKey(contract)}:${tokenId}`;

export function readNftKey(text: string): NftRef | null {
  const [, chain, contract, tokenId] = /^([a-z0-9-]{1,20}):([a-z0-9]{32,44}):(\d{1,78})$/i.exec(text) ?? [];
  const chainId = readNetworkId(chain ?? "");
  const address = toAddress(contract);
  if (!chainId || !address || kindOfAddress(address) !== kindOf(chainId)) return null;
  return isSolana(chainId) && tokenId !== ONLY_ONE ? null : { chainId, contract: address, tokenId };
}

/** Some numbers have 78 digits. Nobody reads those, but both ends help to recognise one. */
export const shortId = (tokenId: string) => (tokenId.length > 10 ? `${tokenId.slice(0, 4)}…${tokenId.slice(-4)}` : tokenId);

export type ArrangedNfts = { real: Nft[]; test: Nft[]; spam: Nft[] };

/**
 * Every page goes below the one before, so that nothing moves away under
 * somebody's finger. Inside a page the ones with a picture come first.
 */
export function arrangeNfts(pages: readonly NftPage[]): ArrangedNfts {
  const all = new Map<string, Nft>();
  for (const { nfts } of pages) {
    for (const nft of [...nfts.filter(({ picture }) => picture), ...nfts.filter(({ picture }) => !picture)]) {
      if (!all.has(nftKey(nft))) all.set(nftKey(nft), nft);
    }
  }
  const wanted = [...all.values()].filter(({ isSpam }) => !isSpam);
  return {
    real: wanted.filter(({ chainId }) => !isTestNetwork(chainId)),
    test: wanted.filter(({ chainId }) => isTestNetwork(chainId)),
    spam: [...all.values()].filter(({ isSpam }) => isSpam),
  };
}

export type Collection = Pick<Nft, "chainId" | "collection"> & { key: string; count: number };

export function collectionsOf(nfts: readonly Nft[]): Collection[] {
  const found = new Map<string, Collection>();
  for (const nft of nfts) {
    const { chainId, collection } = nft;
    const key = collectionKey(nft);
    const known = found.get(key);
    if (known) known.count++;
    else found.set(key, { key, chainId, collection, count: 1 });
  }
  return [...found.values()].sort((a, b) => a.collection.localeCompare(b.collection));
}
