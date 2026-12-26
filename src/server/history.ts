import "server-only";
import { type Address, getAddress, type Hash, isAddress, isHash, numberToHex } from "viem";
import type { HistoryPage, Transfer } from "@/wallet/history";
import { readLogo } from "@/wallet/logo";
import { coinOf, type NetworkId, networks } from "@/wallet/networks";
import { cleanLabel } from "@/wallet/token";
import { AlchemyError, askNetwork } from "./alchemy";

/** Per network and direction. */
const PAGE_SIZE = 40;

/** Transfers of the network's coin by a contract. Alchemy only has these for some networks. */
const HAS_INTERNAL: readonly NetworkId[] = [1, 8453, 137];

/** Every network has two lists: what left this address, and what came to it. Each is read page by page. */
type List = `${NetworkId}:${"from" | "to"}`;
/** Where to go on in each list. An empty key is the start, and a list that is not here has ended. */
type Cursor = Partial<Record<List, string>>;

type AssetTransfer = {
  uniqueId: string;
  hash: string;
  from: string;
  to: string | null;
  asset: string | null;
  category: string;
  rawContract?: { value?: string | null; address?: string | null; decimal?: string | null };
  metadata?: { blockTimestamp?: string };
};
type Answer<T> = { id: number; result?: T; error?: unknown };
type Metadata = { symbol?: string | null; decimals?: number | null; logo?: string | null };

export function readCursor(text: string | null): Cursor | null {
  if (text === null) {
    return Object.fromEntries(networks.flatMap(({ id }) => [[`${id}:from`, ""], [`${id}:to`, ""]]));
  }
  try {
    const known = readCursor(null)!;
    const entries = Object.entries(JSON.parse(text) as Record<string, unknown>);
    const isValid = entries.every(([list, key]) => list in known && typeof key === "string" && key.length < 200);
    return isValid && entries.length > 0 ? (Object.fromEntries(entries) as Cursor) : null;
  } catch {
    return null;
  }
}

/**
 * The next page of every list that has one. Transfers of nothing are left out:
 * anybody can put those in your history, and scammers do, to get an address in
 * there that looks like one you know.
 */
export async function readHistory(address: Address, cursor: Cursor): Promise<HistoryPage> {
  const ids = networks.map(({ id }) => id).filter((id) => `${id}:from` in cursor || `${id}:to` in cursor);
  const results = await Promise.allSettled(ids.map((id) => readNetwork(id, address, cursor)));
  const failed = results.find((result) => result.status === "rejected");
  if (failed && results.every((result) => result.status === "rejected")) throw failed.reason;

  const read = results.flatMap((result) => (result.status === "fulfilled" ? [result.value] : []));
  const next: Cursor = Object.assign({}, ...read.map((network) => network.next));
  return {
    transfers: read.flatMap((network) => network.transfers),
    completeSince: Math.max(0, ...read.map((network) => network.completeSince)),
    next: Object.keys(next).length > 0 ? JSON.stringify(next) : null,
    unavailable: ids.filter((_, index) => results[index].status === "rejected"),
  };
}

async function readNetwork(id: NetworkId, address: Address, cursor: Cursor) {
  const lists = (["from", "to"] as const).filter((side) => `${id}:${side}` in cursor);
  const answers = await ask<{ transfers: AssetTransfer[]; pageKey?: string }>(
    id,
    "alchemy_getAssetTransfers",
    lists.map((side) => {
      const pageKey = cursor[`${id}:${side}`];
      return {
        fromBlock: "0x0",
        toBlock: "latest",
        [`${side}Address`]: address,
        category: ["external", "erc20", ...(HAS_INTERNAL.includes(id) ? ["internal"] : [])],
        order: "desc",
        withMetadata: true,
        excludeZeroValue: true,
        maxCount: numberToHex(PAGE_SIZE),
        ...(pageKey ? { pageKey } : {}),
      };
    }),
  );
  if (answers.some((answer) => !answer.result)) throw new AlchemyError("refused");

  const found = answers.flatMap(({ result }) => result!.transfers);
  const about = await readMetadata(id, found);
  const next: Cursor = {};
  let completeSince = 0;
  answers.forEach(({ result }, index) => {
    const { pageKey, transfers } = result!;
    if (!pageKey) return;
    next[`${id}:${lists[index]}`] = pageKey;
    completeSince = Math.max(completeSince, timeOf(transfers.at(-1)));
  });
  return { transfers: found.flatMap((entry) => readTransfer(id, entry, about) ?? []), next, completeSince };
}

async function ask<T>(id: NetworkId, method: string, params: unknown[]): Promise<Answer<T>[]> {
  const calls = params.map((param, index) => ({ jsonrpc: "2.0" as const, id: index, method, params: [param] }));
  const answers = (await askNetwork(id, calls)) as Answer<T>[];
  if (!Array.isArray(answers)) throw new AlchemyError("unreachable");
  return calls.map((call) => answers.find((answer) => answer.id === call.id) ?? { id: call.id });
}

const timeOf = (entry: AssetTransfer | undefined) => Date.parse(entry?.metadata?.blockTimestamp ?? "") || 0;

/** What a contract says about itself does not change, so it is asked once. */
const remembered = new Map<string, Metadata>();
const MAX_REMEMBERED = 5_000;
const MAX_ASKED = 40;

async function readMetadata(id: NetworkId, entries: AssetTransfer[]): Promise<(contract: Address) => Metadata> {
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

/** Turns one entry into a transfer, or null if a part of it is missing. */
function readTransfer(chainId: NetworkId, entry: AssetTransfer, about: (contract: Address) => Metadata): Transfer | null {
  const { uniqueId, hash, from, to, rawContract } = entry;
  const at = timeOf(entry);
  if (!at || !to || !isHash(hash) || !isAddress(from, { strict: false }) || !isAddress(to, { strict: false })) return null;

  const token = readToken(chainId, entry, about);
  if (!token) return null;
  let amount: bigint;
  try {
    amount = BigInt(rawContract?.value ?? 0);
  } catch {
    return null;
  }
  if (amount <= 0n) return null;
  return {
    id: `${chainId}:${uniqueId}`,
    hash: hash as Hash,
    status: "confirmed",
    at,
    from: getAddress(from),
    to: getAddress(to),
    amount,
    token,
  };
}

function readToken(chainId: NetworkId, { category, asset, rawContract }: AssetTransfer, about: (contract: Address) => Metadata): Transfer["token"] | null {
  if (category !== "erc20") {
    const { symbol, decimals } = coinOf(chainId);
    return { chainId, address: null, symbol, decimals, logo: null };
  }
  const contract = rawContract?.address;
  if (!contract || !isAddress(contract, { strict: false })) return null;
  const address = getAddress(contract);
  const { symbol, decimals: known, logo } = about(address);
  const decimals = known ?? Number(rawContract.decimal ?? NaN);
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 77) return null;
  return { chainId, address, symbol: cleanLabel(symbol ?? asset ?? "", 12) || "Unnamed", decimals, logo: readLogo(logo) };
}
