import "server-only";
import { type SolanaAddress, toSolanaAddress } from "@/wallet/address";
import type { SolanaId } from "@/wallet/networks";
import { type Nft, ONLY_ONE } from "@/wallet/nft";
import { askSolana } from "./alchemy";
import { type About, type Asset, describeTokens, readAsset } from "./solana-assets";
import { readHeld } from "./solana-tokens";

const PAGE_SIZE = 50;
/** Marks the pages that come from the network itself, not from the service that lists NFTs. */
const PLAIN = "plain:";

export async function readSolanaNfts(id: SolanaId, owner: SolanaAddress, pageKey: string) {
  if (pageKey.startsWith(PLAIN)) return readPlain(id, owner, Number(pageKey.slice(PLAIN.length)));
  try {
    return await readListed(id, owner, Number(pageKey || 1));
  } catch (error) {
    // Half of a list and then another one would leave some out and show others twice.
    if (pageKey) throw error;
    return readPlain(id, owner, 0);
  }
}

/** Not every one of these is an NFT, and a collection is not something to hang on a wall. */
const NOT_HERE = ["FungibleToken", "FungibleAsset", "MplCoreCollection"];

async function readListed(id: SolanaId, owner: SolanaAddress, page: number) {
  const { items } = await askSolana<{ items: Asset[] }>(id, "getAssetsByOwner", {
    ownerAddress: owner,
    page,
    limit: PAGE_SIZE,
    sortBy: { sortBy: "created", sortDirection: "desc" },
    options: { showCollectionMetadata: true },
  });
  const nfts = items.flatMap((asset) => {
    const address = toSolanaAddress(asset.id);
    return address && !asset.burnt && !NOT_HERE.includes(asset.interface ?? "") ? [toNft(id, address, readAsset(address, asset))] : [];
  });
  return { nfts, pageKey: items.length === PAGE_SIZE ? String(page + 1) : null };
}

/**
 * The service that lists NFTs does not always answer. The network itself still
 * knows those that are tokens. Core and compressed ones are missing then, and
 * the page says so.
 */
async function readPlain(id: SolanaId, owner: SolanaAddress, start: number) {
  const held = await readHeld(id, owner);
  // The network gives them in any order, and the next page has to go on where this one ends.
  const single = [...held].flatMap(([mint, { balance, decimals }]) => (balance === 1n && decimals === 0 ? [mint] : [])).sort();
  const part = single.slice(start, start + PAGE_SIZE);
  const about = await describeTokens(id, part);
  const nfts = part.flatMap((mint) => {
    const nft = about(mint)?.nft;
    return nft ? [toNft(id, mint, nft)] : [];
  });
  const end = start + PAGE_SIZE;
  return { nfts, pageKey: end < single.length ? `${PLAIN}${end}` : null, isPartial: true };
}

const toNft = (chainId: SolanaId, contract: SolanaAddress, about: About): Nft => ({ chainId, contract, tokenId: ONLY_ONE, balance: "1", ...about });
