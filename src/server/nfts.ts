import "server-only";
import { type EvmAddress, toEvmAddress } from "@/wallet/address";
import { type EvmId, isSolana, type NetworkId } from "@/wallet/networks";
import { type Nft, nftKey, type NftPage, type NftRef, shortId } from "@/wallet/nft";
import { readPicture } from "@/wallet/picture";
import { cleanLabel } from "@/wallet/token";
import { AlchemyError, askNfts } from "./alchemy";
import { type Cursor, writeCursor } from "./cursor";

/** Per network. Some NFTs carry their whole picture with them, so a page can have ten megabytes. */
const PAGE_SIZE = 50;
/** The most that Alchemy describes in one answer. */
const MAX_DESCRIBED = 100;
const MAX_TRAITS = 24;

/** Every network has a list of its own, and each is read page by page. */
type List = `${EvmId}`;
/** Doorstep does not show NFTs on Solana yet. */
const withNfts = (ids: readonly NetworkId[]): EvmId[] => ids.filter((id) => !isSolana(id));
export const nftLists = (ids: readonly NetworkId[]) => withNfts(ids).map((id): List => `${id}`);

type AlchemyNft = {
  contract?: {
    address?: string;
    name?: string | null;
    isSpam?: boolean | string | null;
    openSeaMetadata?: { collectionName?: string | null } | null;
  };
  tokenId?: string;
  tokenType?: string;
  name?: string | null;
  description?: string | null;
  balance?: string;
  image?: { thumbnailUrl?: string | null; pngUrl?: string | null } | null;
  collection?: { name?: string | null } | null;
  raw?: { metadata?: { attributes?: unknown } | string | null };
};

/**
 * Alchemy can also read all networks in one request. That one goes through them
 * one after the other, so the first page would only have NFTs of one or two.
 */
export async function readNfts(address: EvmAddress, asked: readonly NetworkId[], cursor: Cursor<List>): Promise<NftPage> {
  const ids = withNfts(asked).filter((id) => `${id}` in cursor);
  const results = await Promise.allSettled(ids.map((id) => readNetwork(id, address, cursor[`${id}`]!)));
  const failed = results.find((result) => result.status === "rejected");
  if (failed && results.every((result) => result.status === "rejected")) throw failed.reason;

  const next: Cursor<List> = {};
  const nfts = results.flatMap((result, index) => {
    if (result.status === "rejected") return [];
    if (result.value.pageKey) next[`${ids[index]}`] = result.value.pageKey;
    return result.value.nfts;
  });
  return { nfts, next: writeCursor(next), unavailable: ids.filter((_, index) => results[index].status === "rejected") };
}

async function readNetwork(id: EvmId, owner: EvmAddress, pageKey: string) {
  const answer = (await askNfts(id, "getNFTsForOwner", {
    query: { owner, withMetadata: "true", pageSize: String(PAGE_SIZE), ...(pageKey ? { pageKey } : {}) },
  })) as { ownedNfts?: AlchemyNft[]; pageKey?: string | null };
  if (!Array.isArray(answer.ownedNfts)) throw new AlchemyError("unreachable");
  return { nfts: answer.ownedNfts.flatMap((entry) => readNft(id, entry) ?? []), pageKey: answer.pageKey ?? null };
}

/** What an NFT looks like hardly ever changes, so the history asks once. */
const remembered = new Map<string, Nft>();
const MAX_REMEMBERED = 5_000;

/** The names and pictures of NFTs that somebody has or once had. */
export async function describeNfts(id: EvmId, wanted: readonly NftRef[]): Promise<(nft: NftRef) => Nft | undefined> {
  const unknown = new Map(wanted.filter((nft) => !remembered.has(nftKey(nft))).map((nft) => [nftKey(nft), nft]));
  if (unknown.size > 0) {
    const tokens = [...unknown.values()].slice(0, MAX_DESCRIBED).map(({ contract, tokenId }) => ({ contractAddress: contract, tokenId }));
    // Without this the history still has numbers, only no names and pictures.
    const answer = (await askNfts(id, "getNFTMetadataBatch", { body: { tokens } }).catch(() => ({}))) as { nfts?: AlchemyNft[] };
    if (remembered.size > MAX_REMEMBERED) remembered.clear();
    for (const entry of answer.nfts ?? []) {
      const nft = readNft(id, { ...entry, balance: "1" });
      if (nft) remembered.set(nftKey(nft), nft);
    }
  }
  return (nft) => remembered.get(nftKey(nft));
}

/** Turns one entry into an NFT, or null if it is broken. Whoever made the NFT wrote all of its words. */
export function readNft(chainId: NetworkId, entry: AlchemyNft): Nft | null {
  const { contract, tokenType, image } = entry;
  const address = toEvmAddress(contract?.address);
  if (!contract || !address) return null;
  if (tokenType !== "ERC721" && tokenType !== "ERC1155") return null;
  const tokenId = readNumber(entry.tokenId);
  const balance = readNumber(entry.balance ?? "1");
  if (tokenId === null || balance === null || balance === "0") return null;

  const collection =
    cleanLabel(entry.collection?.name || contract.openSeaMetadata?.collectionName || contract.name || "", 40) ||
    "Unnamed collection";
  const small = readPicture(image?.thumbnailUrl);
  const large = readPicture(image?.pngUrl);
  return {
    chainId,
    contract: address,
    tokenId,
    name: cleanLabel(entry.name ?? "", 60) || `${collection} #${shortId(tokenId)}`,
    collection,
    standard: tokenType === "ERC721" ? "ERC-721" : "ERC-1155",
    balance,
    description: cleanLabel(entry.description ?? "", 280) || null,
    traits: readTraits(entry.raw?.metadata),
    picture: small || large ? { small: (small ?? large)!, large: (large ?? small)! } : null,
    isSpam: String(contract.isSpam) === "true",
  };
}

/** Alchemy writes some numbers as 0x0b and others as 11. */
export function readNumber(text: unknown): string | null {
  if (typeof text !== "string" || !/^(0x[0-9a-f]{1,64}|\d{1,78})$/i.test(text)) return null;
  return BigInt(text).toString();
}

function readTraits(metadata: unknown): Nft["traits"] {
  const attributes = (metadata as { attributes?: unknown } | null)?.attributes;
  if (!Array.isArray(attributes)) return [];
  return attributes
    .flatMap((trait: Record<string, unknown> | null) => {
      if (typeof trait?.trait_type !== "string" || !["string", "number", "boolean"].includes(typeof trait.value)) return [];
      const isDate = trait.display_type === "date" && typeof trait.value === "number";
      const day = isDate ? new Date((trait.value as number) * 1000) : null;
      const text = day && !Number.isNaN(day.getTime()) ? day.toISOString().slice(0, 10) : String(trait.value);
      const [name, value] = [cleanLabel(trait.trait_type, 30), cleanLabel(text, 60)];
      return name && value ? [{ name, value }] : [];
    })
    .slice(0, MAX_TRAITS);
}
