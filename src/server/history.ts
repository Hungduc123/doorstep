import "server-only";
import { type Hash, isHash, numberToHex } from "viem";
import { type Accounts, type EvmAddress, isEvm, type SolanaAddress, toEvmAddress } from "@/wallet/address";
import type { HistoryPage, Transfer } from "@/wallet/history";
import { readLogo } from "@/wallet/logo";
import { coinOf, type EvmId, isSolana, type NetworkId, type SolanaId } from "@/wallet/networks";
import { type Nft, type NftRef, shortId } from "@/wallet/nft";
import { cleanLabel } from "@/wallet/token";
import { AlchemyError, askNetwork, whenNotBusy } from "./alchemy";
import { type Cursor, writeCursor } from "./cursor";
import { describeNfts, readNumber } from "./nfts";
import { readSolanaHistory, readSolanaNftHistory } from "./solana";

/** Per network and direction. */
const PAGE_SIZE = 40;

/** Transfers of the network's coin by a contract. Alchemy only has these for some networks. */
const HAS_INTERNAL: readonly EvmId[] = [1, 8453, 137, 4663];

/** A network has two lists: what left this address, and what came to it. Solana has both in one. */
type List = `${EvmId}:${"from" | "to"}` | `${SolanaId}:all`;
export const historyLists = (ids: readonly NetworkId[]): List[] =>
  ids.flatMap((id): List[] => (isSolana(id) ? [`${id}:all`] : [`${id}:from`, `${id}:to`]));

type AssetTransfer = {
  uniqueId: string;
  hash: string;
  from: string;
  to: string | null;
  asset: string | null;
  category: string;
  /** For ERC-721. */
  tokenId?: string | null;
  /** One ERC-1155 transfer can move several NFTs at once. */
  erc1155Metadata?: { tokenId: string; value: string }[] | null;
  rawContract?: { value?: string | null; address?: string | null; decimal?: string | null };
  metadata?: { blockTimestamp?: string };
};
type Answer<T> = { id: number; result?: T; error?: unknown };
type Metadata = { symbol?: string | null; decimals?: number | null; logo?: string | null };

/**
 * The next page of every list that has one. Transfers of nothing are left out:
 * anybody can put those in your history, and scammers do, to get an address in
 * there that looks like one you know.
 */
export async function readHistory({ evm, solana }: Accounts, asked: readonly NetworkId[], cursor: Cursor<List>): Promise<HistoryPage> {
  const ids = asked.filter((id) => historyLists([id]).some((list) => list in cursor));
  const results = await Promise.allSettled(
    ids.map((id) => (isSolana(id) ? readSolana(id, solana!, cursor) : readNetwork(id, evm!, cursor))),
  );
  const failed = results.find((result) => result.status === "rejected");
  if (failed && results.every((result) => result.status === "rejected")) throw failed.reason;

  const read = results.flatMap((result) => (result.status === "fulfilled" ? [result.value] : []));
  const next: Cursor<List> = Object.assign({}, ...read.map((network) => network.next));
  return {
    transfers: read.flatMap((network) => network.transfers),
    completeSince: Math.max(0, ...read.map((network) => network.completeSince)),
    next: writeCursor(next),
    unavailable: ids.filter((_, index) => results[index].status === "rejected"),
  };
}

/** How one NFT came to this address, and how it left. */
export async function readNftHistory({ evm, solana }: Accounts, { chainId, contract, tokenId }: NftRef): Promise<HistoryPage> {
  if (isSolana(chainId)) return solana && !isEvm(contract) ? readSolanaNftHistory(chainId, contract, solana) : NOTHING;
  if (!evm) return NOTHING;
  const answers = await ask<{ transfers: AssetTransfer[] }>(
    chainId,
    "alchemy_getAssetTransfers",
    (["from", "to"] as const).map((side) => ({
      ...listOf(evm, side),
      category: NFT_CATEGORIES,
      contractAddresses: [contract],
      maxCount: numberToHex(MAX_FROM_ONE_CONTRACT),
    })),
  );
  if (answers.some((answer) => !answer.result)) throw new AlchemyError("refused");
  const found = answers.flatMap(({ result }) => result!.transfers).filter((entry) => nftsIn(entry).some((nft) => nft.tokenId === tokenId));
  const transfers = (await readTransfers(chainId, found)).filter(({ nft }) => nft?.tokenId === tokenId);
  // Somebody who sends it to themselves has the same transfer in both lists.
  const once = [...new Map(transfers.map((transfer) => [transfer.id, transfer])).values()];
  return { transfers: once.sort((a, b) => b.at - a.at), completeSince: 0, next: null, unavailable: [] };
}

const NOTHING: HistoryPage = { transfers: [], completeSince: 0, next: null, unavailable: [] };
const NFT_CATEGORIES = ["erc721", "erc1155"];
const MAX_FROM_ONE_CONTRACT = 1_000;

const listOf = (address: EvmAddress, side: "from" | "to") => ({
  fromBlock: "0x0",
  toBlock: "latest",
  [`${side}Address`]: address,
  order: "desc",
  withMetadata: true,
  excludeZeroValue: true,
});

async function readSolana(id: SolanaId, address: SolanaAddress, cursor: Cursor<List>) {
  const { next, ...page } = await readSolanaHistory(id, address, cursor[`${id}:all`]!);
  return { ...page, next: (next ? { [`${id}:all`]: next } : {}) as Cursor<List> };
}

async function readNetwork(id: EvmId, address: EvmAddress, cursor: Cursor<List>) {
  const lists = (["from", "to"] as const).filter((side) => `${id}:${side}` in cursor);
  const answers = await ask<{ transfers: AssetTransfer[]; pageKey?: string }>(
    id,
    "alchemy_getAssetTransfers",
    lists.map((side) => {
      const pageKey = cursor[`${id}:${side}`];
      return {
        ...listOf(address, side),
        category: ["external", "erc20", ...NFT_CATEGORIES, ...(HAS_INTERNAL.includes(id) ? ["internal"] : [])],
        maxCount: numberToHex(PAGE_SIZE),
        ...(pageKey ? { pageKey } : {}),
      };
    }),
  );
  if (answers.some((answer) => !answer.result)) throw new AlchemyError("refused");

  const found = answers.flatMap(({ result }) => result!.transfers);
  const next: Cursor<List> = {};
  let completeSince = 0;
  answers.forEach(({ result }, index) => {
    const { pageKey, transfers } = result!;
    if (!pageKey) return;
    next[`${id}:${lists[index]}`] = pageKey;
    completeSince = Math.max(completeSince, timeOf(transfers.at(-1)));
  });
  return { transfers: await readTransfers(id, found), next, completeSince };
}

async function ask<T>(id: EvmId, method: string, params: unknown[]): Promise<Answer<T>[]> {
  const calls = params.map((param, index) => ({ jsonrpc: "2.0" as const, id: index, method, params: [param] }));
  const answers = (await whenNotBusy(() => askNetwork(id, calls))) as Answer<T>[];
  if (!Array.isArray(answers)) throw new AlchemyError("unreachable");
  return calls.map((call) => answers.find((answer) => answer.id === call.id) ?? { id: call.id });
}

const timeOf = (entry: AssetTransfer | undefined) => Date.parse(entry?.metadata?.blockTimestamp ?? "") || 0;

/** What a contract says about itself does not change, so it is asked once. */
const remembered = new Map<string, Metadata>();
const MAX_REMEMBERED = 5_000;
const MAX_ASKED = 40;

async function readMetadata(id: EvmId, entries: AssetTransfer[]): Promise<(contract: string) => Metadata> {
  const keyOf = (contract: string) => `${id}:${contract.toLowerCase()}`;
  const contracts = new Set(entries.flatMap(({ category, rawContract }) => (category === "erc20" && rawContract?.address) || []));
  const unknown = [...contracts].filter((contract) => !remembered.has(keyOf(contract))).slice(0, MAX_ASKED);
  if (unknown.length > 0) {
    // Without this the history still has amounts and symbols, only no logos.
    const answers = await ask<Metadata>(id, "alchemy_getTokenMetadata", unknown).catch(() => []);
    if (remembered.size > MAX_REMEMBERED) remembered.clear();
    answers.forEach(({ result }, index) => result && remembered.set(keyOf(unknown[index]), result));
  }
  return (contract) => remembered.get(keyOf(contract)) ?? {};
}

async function readTransfers(id: EvmId, entries: AssetTransfer[]): Promise<Transfer[]> {
  const nfts = entries.flatMap((entry) => nftsIn(entry).map(({ tokenId }) => ({ chainId: id, contract: contractOf(entry)!, tokenId })));
  const [aboutToken, aboutNft] = await Promise.all([readMetadata(id, entries), describeNfts(id, nfts)]);
  return entries.flatMap((entry) => {
    const base = readBase(id, entry);
    if (!base) return [];
    if (NFT_CATEGORIES.includes(entry.category)) return readNftTransfers(id, entry, base, aboutNft);
    const token = readToken(id, entry, aboutToken);
    const amount = BigInt(readNumber(entry.rawContract?.value) ?? 0);
    return token && amount > 0n ? [{ ...base, amount, token }] : [];
  });
}

type Base = Omit<Transfer, "amount" | "token" | "nft">;

/** What every transfer has, or null if a part of it is missing. */
function readBase(chainId: NetworkId, entry: AssetTransfer): Base | null {
  const { uniqueId, hash } = entry;
  const [at, from, to] = [timeOf(entry), toEvmAddress(entry.from), toEvmAddress(entry.to)];
  if (!at || !from || !to || !isHash(hash)) return null;
  return { id: `${chainId}:${uniqueId}`, hash: hash as Hash, status: "confirmed", at, from, to };
}

const contractOf = ({ rawContract }: AssetTransfer) => toEvmAddress(rawContract?.address);

/** Which NFTs moved, and how many of each. */
function nftsIn(entry: AssetTransfer): { tokenId: string; amount: bigint }[] {
  if (!contractOf(entry)) return [];
  const moved =
    entry.category === "erc721" ? [{ tokenId: entry.tokenId, value: "1" }] : entry.category === "erc1155" ? (entry.erc1155Metadata ?? []) : [];
  return moved.flatMap(({ tokenId, value }) => {
    const [id, amount] = [readNumber(tokenId), BigInt(readNumber(value) ?? 0)];
    return id !== null && amount > 0n ? [{ tokenId: id, amount }] : [];
  });
}

const readNftTransfers = (chainId: NetworkId, entry: AssetTransfer, base: Base, about: (nft: NftRef) => Nft | undefined): Transfer[] =>
  nftsIn(entry).map(({ tokenId, amount }, index): Transfer => {
    const contract = contractOf(entry)!;
    const { name, collection = "Unnamed collection", picture = null, isSpam = false } = about({ chainId, contract, tokenId }) ?? {};
    const standard = entry.category === "erc721" ? "ERC-721" : "ERC-1155";
    return {
      ...base,
      id: index === 0 ? base.id : `${base.id}:${index}`,
      amount,
      token: { chainId, address: contract, symbol: collection, decimals: 0, logo: null },
      nft: { tokenId, standard, name: name ?? `NFT #${shortId(tokenId)}`, collection, picture, isSpam },
    };
  });

function readToken(chainId: NetworkId, entry: AssetTransfer, about: (contract: string) => Metadata): Transfer["token"] | null {
  const { category, asset, rawContract } = entry;
  if (category !== "erc20") {
    const { symbol, decimals } = coinOf(chainId);
    return { chainId, address: null, symbol, decimals, logo: null };
  }
  const address = contractOf(entry);
  if (!address) return null;
  const { symbol, decimals: known, logo } = about(address);
  const decimals = known ?? Number(rawContract?.decimal ?? NaN);
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 77) return null;
  return { chainId, address, symbol: cleanLabel(symbol ?? asset ?? "", 12) || "Unnamed", decimals, logo: readLogo(logo) };
}
