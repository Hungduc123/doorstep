import "server-only";
import { type Address, getAddress, isAddress, zeroAddress } from "viem";
import { readLogo, trustWalletLogo } from "@/wallet/logo";
import { coinOf, type NetworkId, networks } from "@/wallet/networks";
import { cleanLabel, type Token, type TokenList } from "@/wallet/token";
import type { RpcCall } from "./rpc-policy";

/**
 * Alchemy puts the key inside the address of every request. So the key, and
 * anything that repeats a request address (such as an error message), must
 * never leave this file.
 */
const SLUGS: Record<NetworkId, string> = {
  1: "eth-mainnet",
  8453: "base-mainnet",
  42161: "arb-mainnet",
  10: "opt-mainnet",
  137: "matic-mainnet",
  11155111: "eth-sepolia",
  84532: "base-sepolia",
};

const TIMEOUT = 15_000;
const MAX_PAGES = 5;
const MAX_NETWORKS_PER_REQUEST = 5;

export type AlchemyProblem = "missing-key" | "bad-key" | "busy" | "refused" | "unreachable";

export class AlchemyError extends Error {
  constructor(readonly problem: AlchemyProblem) {
    super(problem);
  }
}

function key(): string {
  const value = process.env.ALCHEMY_API_KEY?.trim();
  if (!value) throw new AlchemyError("missing-key");
  return value;
}

/** The tests replace these addresses with a local stand-in. */
const dataUrl = () => `${process.env.ALCHEMY_DATA_URL ?? "https://api.g.alchemy.com/data/v1"}/${key()}`;
const rpcUrl = (network: NetworkId) =>
  `${(process.env.ALCHEMY_RPC_URL ?? "https://{network}.g.alchemy.com/v2").replace("{network}", SLUGS[network])}/${key()}`;

const nftUrl = (network: NetworkId) =>
  `${(process.env.ALCHEMY_NFT_URL ?? "https://{network}.g.alchemy.com/nft/v3").replace("{network}", SLUGS[network])}/${key()}`;

const post = (url: string, body: unknown) =>
  read(url, { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify(body) });

async function read(url: string, request: RequestInit): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(url, {
      ...request,
      signal: AbortSignal.timeout(TIMEOUT),
      cache: "no-store",
    });
    if (response.ok) return await response.json();
  } catch {
    throw new AlchemyError("unreachable");
  }
  if (response.status === 401) throw new AlchemyError("bad-key");
  if (response.status === 429) throw new AlchemyError("busy");
  throw new AlchemyError(response.status < 500 ? "refused" : "unreachable");
}

export async function askNetwork(network: NetworkId, body: RpcCall | RpcCall[]): Promise<unknown> {
  const url = rpcUrl(network);
  if (!Array.isArray(body)) return askOne(url, body);
  const trials = body.filter(isTrialRun);
  const reads = body.filter((call) => !isTrialRun(call));
  const [answers, ...trialAnswers] = await Promise.all([
    reads.length > 0 ? post(url, reads) : [],
    ...trials.map((call) => askOne(url, call)),
  ]);
  return Array.isArray(answers) ? [...answers, ...trialAnswers] : answers;
}

export async function askNfts(
  network: NetworkId,
  method: "getNFTsForOwner" | "getNFTMetadataBatch",
  { query, body }: { query?: Record<string, string>; body?: unknown },
): Promise<unknown> {
  const url = `${nftUrl(network)}/${method}${query ? `?${new URLSearchParams(query)}` : ""}`;
  return whenNotBusy(() => (body ? post(url, body) : read(url, { headers: { accept: "application/json" } })));
}

const PAUSES = [1_000, 2_000, 4_000];

/**
 * A free plan answers 500 units a second, and the NFTs of one address on every
 * network cost 3,360. So this waits for its turn instead of giving up. Calls from
 * the browser do not need it, because viem tries those again by itself.
 */
export async function whenNotBusy<T>(ask: () => Promise<T>): Promise<T> {
  for (const pause of PAUSES) {
    try {
      return await ask();
    } catch (error) {
      if (!(error instanceof AlchemyError) || error.problem !== "busy") throw error;
    }
    // Not all at the same moment again.
    await new Promise((resolve) => setTimeout(resolve, pause * (0.75 + Math.random() / 2)));
  }
  return ask();
}

const isTrialRun = (call: RpcCall) => call.method === "eth_simulateV1";
const isRefusal = (error: unknown) => error instanceof AlchemyError && error.problem === "refused";

/**
 * Not every network and plan has trial runs. They travel alone, so that a
 * refusal cannot take other calls down with it, and the browser hears that the
 * method is missing. It then checks the transfer in another way (see facts.ts).
 */
async function askOne(url: string, call: RpcCall): Promise<unknown> {
  try {
    return await post(url, call);
  } catch (error) {
    if (!isRefusal(error) || !isTrialRun(call)) throw error;
    return { jsonrpc: "2.0", id: call.id, error: { code: -32601, message: "This network has no trial runs" } };
  }
}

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

export async function readTokens(address: Address): Promise<TokenList> {
  const ids = networks.map((network) => network.id);
  const groups = Array.from({ length: Math.ceil(ids.length / MAX_NETWORKS_PER_REQUEST) }, (_, index) =>
    ids.slice(index * MAX_NETWORKS_PER_REQUEST, (index + 1) * MAX_NETWORKS_PER_REQUEST),
  );
  return readAll(groups, (group) =>
    readGroup(address, group).catch((error: unknown) => {
      // Networks are switched on one by one in the Alchemy dashboard, and one that
      // is off makes the whole request fail. The others may still have an answer.
      if (!isRefusal(error) || group.length === 1) throw error;
      return readAll(
        group.map((id) => [id]),
        (single) => readGroup(address, single),
      );
    }),
  );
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
    const answer = (await post(`${dataUrl()}/assets/tokens/by-address`, {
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
  return { tokens: [...tokens.values()], unavailable: [...unavailable] };
}

const networkFrom = (slug: string | undefined) => networks.find((network) => SLUGS[network.id] === slug)?.id;

/** Turns one entry into a token, or null if it is empty or cannot be trusted. */
export function readToken(entry: AlchemyToken): Token | null {
  const chainId = networkFrom(entry.network);
  if (!chainId || entry.error) return null;

  const isCoin = entry.tokenAddress === null || entry.tokenAddress === zeroAddress;
  if (!isCoin && !isAddress(entry.tokenAddress!, { strict: false })) return null;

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
  const address = isCoin ? null : getAddress(entry.tokenAddress!);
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
