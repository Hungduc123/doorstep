import "server-only";
import { shortAddress, type SolanaAddress, toSolanaAddress } from "@/wallet/address";
import type { SolanaId } from "@/wallet/networks";
import type { Nft } from "@/wallet/nft";
import { bytesIn } from "@/wallet/solana/accounts";
import { readCoreAsset, readCoreCollection } from "@/wallet/solana/programs";
import { cleanLabel } from "@/wallet/token";
import { askSolana } from "./alchemy";
import { sealPicture } from "./pictures";
import { describeMints } from "./solana-mints";
import type { Piece } from "./solana-moves";
import { looksLikeSpam } from "./solana-spam";
import { readTraits } from "./traits";

/** An NFT in the words of the service that lists them. Whoever made it wrote nearly everything here. */
export type Asset = {
  id?: string;
  interface?: string;
  burnt?: boolean;
  content?: {
    json_uri?: string;
    files?: { uri?: string; cdn_uri?: string; mime?: string }[] | null;
    links?: { image?: string } | null;
    metadata?: { name?: string; description?: string; attributes?: unknown } | null;
  };
  compression?: { compressed?: boolean };
  grouping?: { group_key?: string; group_value?: string; verified?: boolean; collection_metadata?: { name?: string } | null }[] | null;
};

/** What all the ways to read an NFT have in common. */
export type About = Pick<Nft, "name" | "collection" | "group" | "standard" | "picture" | "isSpam" | "description" | "traits">;

type Known = {
  standard: Nft["standard"];
  name?: string;
  group?: SolanaAddress | null;
  groupName?: string;
  image?: unknown;
  page?: unknown;
  description?: unknown;
  metadata?: unknown;
};

export const NO_COLLECTION = "No collection";

export function toAbout(nft: SolanaAddress, { standard, group = null, groupName = "", image, page, metadata, ...known }: Known): About {
  const collection = cleanLabel(groupName, 40) || (group ? "Unnamed collection" : NO_COLLECTION);
  const name = cleanLabel(known.name ?? "", 60) || `NFT ${shortAddress(nft)}`;
  const description = typeof known.description === "string" ? known.description : "";
  return {
    name,
    collection,
    group,
    standard,
    picture: sealPicture(image, page),
    isSpam: looksLikeSpam([name, collection], description),
    description: cleanLabel(description, 280) || null,
    traits: readTraits(metadata),
  };
}

type Wanted = { address: SolanaAddress } & Partial<Piece>;
export type Described = { symbol: string; nft: About | null };

/** NFTs without a token hardly ever change either. */
const remembered = new Map<string, About>();
const MAX_REMEMBERED = 5_000;
/** The most accounts that one question may have. */
const MAX_ASKED = 100;

/** Says what moved: for a token how it is called, and for an NFT everything that a line of the history shows. */
export async function describeAssets(id: SolanaId, wanted: readonly Wanted[]): Promise<(address: SolanaAddress) => Described | undefined> {
  const tokens = wanted.filter(({ standard }) => !standard).map(({ address }) => address);
  const pieces = new Map(wanted.flatMap(({ address, standard, name, page }) => (standard ? [[address, { standard, name, page }] as const] : [])));
  const [aboutToken, aboutPiece] = await Promise.all([describeTokens(id, tokens), describePieces(id, pieces)]);
  return (address) => {
    const nft = aboutPiece(address);
    return nft ? { symbol: "", nft } : aboutToken(address);
  };
}

/** Tokens, and NFTs that are one. The name of a collection is in a token of its own. */
export async function describeTokens(id: SolanaId, mints: readonly SolanaAddress[]): Promise<(mint: SolanaAddress) => Described | undefined> {
  const about = await describeMints(id, mints);
  const aboutGroup = await describeMints(id, mints.flatMap((mint) => about(mint)?.nft?.group ?? []));
  return (address) => {
    const mint = about(address);
    if (!mint) return undefined;
    const { name, symbol, nft } = mint;
    const groupName = nft?.group ? aboutGroup(nft.group)?.name : undefined;
    return { symbol, nft: nft && toAbout(address, { ...nft, name, groupName }) };
  };
}

async function describePieces(id: SolanaId, pieces: ReadonlyMap<SolanaAddress, Piece>): Promise<(address: SolanaAddress) => About | undefined> {
  const keyOf = (address: SolanaAddress) => `${id}:${address}`;
  const unknown = [...pieces.keys()].filter((address) => !remembered.has(keyOf(address)));
  const ofKind = (kind: Nft["standard"]) => unknown.filter((address) => pieces.get(address)?.standard === kind).slice(0, MAX_ASKED);
  // Without these the history still says what moved, only not what it is called.
  const found = (
    await Promise.all([readCores(id, ofKind("Core NFT")).catch(() => []), readCompressed(id, ofKind("Compressed NFT")).catch(() => [])])
  ).flat();
  if (remembered.size > MAX_REMEMBERED) remembered.clear();
  for (const [address, about] of found) remembered.set(keyOf(address), about);
  return (address) => {
    const piece = pieces.get(address);
    return piece && (remembered.get(keyOf(address)) ?? toAbout(address, piece));
  };
}

type Found = readonly (readonly [SolanaAddress, About])[];

async function readCores(id: SolanaId, addresses: readonly SolanaAddress[]): Promise<Found> {
  const assets = (await readBytes(id, addresses)).map(readCoreAsset);
  const groups = [...new Set(assets.flatMap((asset) => asset?.collection ?? []))];
  const names = new Map((await readBytes(id, groups)).map((bytes, index) => [groups[index], readCoreCollection(bytes)?.name]));
  return addresses.flatMap((address, index) => {
    const asset = assets[index];
    if (!asset) return [];
    const { name, page, collection: group } = asset;
    return [[address, toAbout(address, { standard: "Core NFT", name, page, group, groupName: group ? names.get(group) : undefined })] as const];
  });
}

async function readBytes(id: SolanaId, addresses: readonly SolanaAddress[]): Promise<Uint8Array[]> {
  if (addresses.length === 0) return [];
  const { value } = await askSolana<{ value: ({ data: unknown } | null)[] }>(id, "getMultipleAccounts", [addresses, { encoding: "base64" }]);
  return value.map(bytesIn);
}

async function readCompressed(id: SolanaId, addresses: readonly SolanaAddress[]): Promise<Found> {
  if (addresses.length === 0) return [];
  const assets = await askSolana<(Asset | null)[]>(id, "getAssets", { ids: addresses });
  return assets.flatMap((asset) => {
    const address = addresses.find((wanted) => wanted === asset?.id);
    return asset && address ? [[address, readAsset(address, asset)] as const] : [];
  });
}

/** Turns what the service says into what we show. */
export function readAsset(address: SolanaAddress, { interface: kind, content, compression, grouping }: Asset): About {
  const collection = grouping?.find(({ group_key, verified }) => group_key === "collection" && verified !== false);
  const file = content?.files?.find(({ mime, uri }) => uri && (!mime || mime.startsWith("image/")));
  return toAbout(address, {
    standard: compression?.compressed
      ? "Compressed NFT"
      : kind === "MplCoreAsset"
        ? "Core NFT"
        : kind === "ProgrammableNFT"
          ? "Programmable NFT"
          : "NFT",
    name: content?.metadata?.name,
    description: content?.metadata?.description,
    metadata: content?.metadata,
    group: toSolanaAddress(collection?.group_value),
    groupName: collection?.collection_metadata?.name,
    image: content?.links?.image || file?.uri,
    page: content?.json_uri,
  });
}
