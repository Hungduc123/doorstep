import "server-only";
import { zeroAddress } from "viem";
import { type Accounts, type Address, toEvmAddress, toSolanaAddress } from "@/wallet/address";
import { readLogo, trustWalletLogo } from "@/wallet/logo";
import { coinOf, isSolana, type NetworkId } from "@/wallet/networks";
import { cleanLabel, type Token, type TokenList } from "@/wallet/token";
import { askData, isRefusal, networkFrom, SLUGS } from "./alchemy";
import { readDevnetTokens, withoutNfts } from "./solana-tokens";

const MAX_PAGES = 5;
const MAX_NETWORKS_PER_REQUEST = 5;

type AlchemyToken = {
  network: string;
  tokenAddress: string | null;
  tokenBalance: string | null;
  tokenMetadata?: {
    decimals?: number | null;
    name?: string | null;
    symbol?: string | null;
    logo?: string | null;
  } | null;
  tokenPrices?: { currency: string; value: string }[] | null;
  error?: string | null;
};

type AlchemyPage = {
  data?: { tokens?: AlchemyToken[]; pageKey?: string | null };
  error?: { partialErrors?: { network?: string }[] };
};

/** The networks in one group are asked for together, and they all have the same account. */
export async function readTokens(accounts: Accounts, ids: readonly NetworkId[]): Promise<TokenList> {
  const { evm, solana } = accounts;
  const like = ids.filter((id) => !isSolana(id));
  const groups: NetworkId[][] = [
    ...Array.from({ length: Math.ceil(like.length / MAX_NETWORKS_PER_REQUEST) }, (_, index) =>
      like.slice(index * MAX_NETWORKS_PER_REQUEST, (index + 1) * MAX_NETWORKS_PER_REQUEST),
    ),
    ...ids.filter(isSolana).map((id) => [id]),
  ];
  if (groups.length === 0) return { tokens: [], unavailable: [] };
  return readAll(groups, (group) => {
    // The service that lists tokens does not know this network.
    if (group[0] === "solana-devnet") return readDevnetTokens(solana!);
    const address = isSolana(group[0]) ? solana! : evm!;
    return readGroup(address, group).catch((error: unknown) => {
      // Networks are switched on one by one in the Alchemy dashboard, and one that
      // is off makes the whole request fail. The others may still have an answer.
      if (!isRefusal(error) || group.length === 1) throw error;
      return readAll(
        group.map((id) => [id]),
        (single) => readGroup(address, single),
      );
    });
  });
}

/** Any answer is better than none. Only if every group fails is there an error. */
async function readAll(groups: NetworkId[][], read: (group: NetworkId[]) => Promise<TokenList>): Promise<TokenList> {
  const results = await Promise.allSettled(groups.map(read));
  if (results.every((result) => result.status === "rejected")) throw results[0].reason;
  return {
    tokens: results.flatMap((result) => (result.status === "fulfilled" ? result.value.tokens : [])),
    unavailable: results.flatMap((result, index) =>
      result.status === "fulfilled" ? result.value.unavailable : groups[index],
    ),
  };
}

async function readGroup(address: Address, ids: NetworkId[]): Promise<TokenList> {
  const tokens = new Map<string, Token>();
  const unavailable = new Set<NetworkId>();
  let pageKey: string | undefined;

  for (let page = 0; page < MAX_PAGES; page++) {
    const answer = (await askData({
      addresses: [{ address, networks: ids.map((id) => SLUGS[id]) }],
      withMetadata: true,
      withPrices: true,
      includeNativeTokens: true,
      includeErc20Tokens: true,
      ...(pageKey ? { pageKey } : {}),
    })) as AlchemyPage;

    for (const { network } of answer.error?.partialErrors ?? []) {
      const id = networkFrom(network);
      if (id) unavailable.add(id);
    }
    for (const entry of answer.data?.tokens ?? []) {
      const token = readToken(entry);
      if (token) tokens.set(`${token.chainId}:${token.address}`, token);
    }
    pageKey = answer.data?.pageKey ?? undefined;
    if (!pageKey) break;
  }
  const all = [...tokens.values()];
  return { tokens: isSolana(ids[0]) ? await withoutNfts(ids[0], all) : all, unavailable: [...unavailable] };
}

/** Turns one entry into a token, or null if it is empty or cannot be trusted. */
export function readToken(entry: AlchemyToken): Token | null {
  const chainId = networkFrom(entry.network);
  if (!chainId || entry.error) return null;

  const isCoin = entry.tokenAddress === null || entry.tokenAddress === zeroAddress;
  const address = isCoin ? null : isSolana(chainId) ? toSolanaAddress(entry.tokenAddress) : toEvmAddress(entry.tokenAddress);
  if (!isCoin && !address) return null;

  const coin = coinOf(chainId);
  const decimals = isCoin ? coin.decimals : entry.tokenMetadata?.decimals;
  // Without decimals an amount could be wrong by a factor of a trillion.
  if (typeof decimals !== "number" || !Number.isInteger(decimals) || decimals < 0 || decimals > 77) return null;

  let balance: bigint;
  try {
    balance = BigInt(entry.tokenBalance ?? 0);
  } catch {
    return null;
  }
  if (balance <= 0n) return null;

  const quoted = Number(entry.tokenPrices?.find((price) => price.currency.toLowerCase() === "usd")?.value ?? NaN);
  const price = Number.isFinite(quoted) && quoted > 0 ? quoted : null;
  // Without a price it is most likely spam, and nobody has a logo for that.
  const listed = address && price ? trustWalletLogo(chainId, address) : null;
  return {
    chainId,
    address,
    symbol: isCoin ? coin.symbol : cleanLabel(entry.tokenMetadata?.symbol ?? "", 12) || "Unnamed",
    name: isCoin ? coin.name : cleanLabel(entry.tokenMetadata?.name ?? "", 40) || "Unnamed token",
    decimals,
    balance,
    price,
    logo: address && (readLogo(entry.tokenMetadata?.logo) ?? listed),
  };
}
