import "server-only";
import { type EvmId, type NetworkId, networks, type SolanaId } from "@/wallet/networks";
import type { RpcCall } from "./rpc-policy";

/**
 * Alchemy puts the key inside the address of every request. So the key, and
 * anything that repeats a request address (such as an error message), must
 * never leave this file.
 */
export const SLUGS: Record<NetworkId, string> = {
  1: "eth-mainnet",
  8453: "base-mainnet",
  42161: "arb-mainnet",
  10: "opt-mainnet",
  137: "matic-mainnet",
  4663: "robinhood-mainnet",
  solana: "solana-mainnet",
  11155111: "eth-sepolia",
  84532: "base-sepolia",
  421614: "arb-sepolia",
  11155420: "opt-sepolia",
  // The answers call it this, whichever of its two names was asked for.
  80002: "matic-amoy",
  46630: "robinhood-testnet",
  "solana-devnet": "solana-devnet",
};

export const networkFrom = (slug: string | undefined) => networks.find((network) => SLUGS[network.id] === slug)?.id;

const TIMEOUT = 15_000;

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

const nftUrl = (network: EvmId) =>
  `${(process.env.ALCHEMY_NFT_URL ?? "https://{network}.g.alchemy.com/nft/v3").replace("{network}", SLUGS[network])}/${key()}`;

const post = (url: string, body: unknown) =>
  read(url, { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify(body) });

export const askData = (body: unknown) => post(`${dataUrl()}/assets/tokens/by-address`, body);

const read = async (url: string, request: RequestInit): Promise<unknown> => JSON.parse(await readText(url, request));

async function readText(url: string, request: RequestInit): Promise<string> {
  let response: Response;
  try {
    response = await fetch(url, {
      ...request,
      signal: AbortSignal.timeout(TIMEOUT),
      cache: "no-store",
    });
    if (response.ok) return await response.text();
  } catch {
    throw new AlchemyError("unreachable");
  }
  if (response.status === 401) throw new AlchemyError("bad-key");
  if (response.status === 429) throw new AlchemyError("busy");
  throw new AlchemyError(response.status < 500 ? "refused" : "unreachable");
}

export async function askNetwork(network: EvmId, body: RpcCall | RpcCall[]): Promise<unknown> {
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

/**
 * Solana answers with whole numbers that can be larger than JavaScript reads
 * from JSON. So the browser gets the answer as it is, letter by letter.
 */
export const passToSolana = (network: SolanaId, call: RpcCall): Promise<string> =>
  readText(rpcUrl(network), { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify(call) });

/** For the server's own questions. */
export async function askSolana<T>(network: SolanaId, method: string, params: unknown[] | Record<string, unknown>): Promise<T> {
  const answer = (await whenNotBusy(() => post(rpcUrl(network), { jsonrpc: "2.0", id: 1, method, params }))) as { result?: T };
  if (answer.result === undefined) throw new AlchemyError("refused");
  return answer.result;
}

export async function askNfts(
  network: EvmId,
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
export const isRefusal = (error: unknown) => error instanceof AlchemyError && error.problem === "refused";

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
