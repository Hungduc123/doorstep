import "server-only";

import { getBase64Encoder, getCompiledTransactionMessageDecoder, getTransactionDecoder } from "@solana/kit";
import type { SolanaAddress } from "@/wallet/address";

/**
 * What the browser may ask a network. Everything here only reads. Signed
 * transactions are sent by the person's own wallet, so there is no need to
 * accept eth_sendRawTransaction.
 */
const READS = new Set([
  "eth_blockNumber",
  "eth_call",
  "eth_chainId",
  "eth_estimateGas",
  "eth_feeHistory",
  "eth_gasPrice",
  "eth_getBalance",
  "eth_getBlockByNumber",
  "eth_getCode",
  "eth_getTransactionByHash",
  "eth_getTransactionBySenderAndNonce",
  "eth_getTransactionCount",
  "eth_getTransactionReceipt",
  "eth_maxPriorityFeePerGas",
  "eth_simulateV1",
]);

const SOLANA_READS = new Set([
  "getAccountInfo",
  // Compressed NFTs have no account. Alchemy knows them, and the way up their tree.
  "getAsset",
  "getAssetProof",
  "getBalance",
  "getBlockHeight",
  "getLatestBlockhash",
  "getMinimumBalanceForRentExemption",
  "getMultipleAccounts",
  "getRecentPrioritizationFees",
  "getSignatureStatuses",
  "getTokenAccountsByOwner",
  "simulateTransaction",
]);

export const MAX_BODY_BYTES = 64 * 1024;
const MAX_BATCH = 20;

export type RpcCall = { jsonrpc: "2.0"; id: number | string; method: string; params: unknown[] };

/** Rebuilds the request from the parts we know. Returns null if any part is not allowed. */
export function readRpcBody(body: unknown): RpcCall | RpcCall[] | null {
  if (!Array.isArray(body)) return readCall(body);
  if (body.length === 0 || body.length > MAX_BATCH) return null;
  const calls = body.map((entry) => readCall(entry));
  return calls.every((call) => call !== null) ? calls : null;
}

/**
 * Wallets for Solana sign a transaction and leave the sending to the site, so
 * that it goes to the network that was checked. Only what this person pays for
 * is sent. Otherwise anybody could send things through this server.
 */
export function readSolanaBody(body: unknown, payer: SolanaAddress | undefined): RpcCall | null {
  const call = readCall(body, new Set([...SOLANA_READS, "sendTransaction"]));
  return call && (call.method !== "sendTransaction" || (payer && payerOf(call.params[0]) === payer)) ? call : null;
}

function payerOf(wire: unknown): SolanaAddress | null {
  try {
    const { messageBytes } = getTransactionDecoder().decode(getBase64Encoder().encode(wire as string));
    return getCompiledTransactionMessageDecoder().decode(messageBytes).staticAccounts[0];
  } catch {
    return null;
  }
}

function readCall(value: unknown, allowed: ReadonlySet<string> = READS): RpcCall | null {
  if (typeof value !== "object" || value === null) return null;
  const { id, method, params = [] } = value as Record<string, unknown>;
  if (typeof id !== "number" && typeof id !== "string") return null;
  if (typeof method !== "string" || !allowed.has(method) || !Array.isArray(params)) return null;
  return { jsonrpc: "2.0", id, method, params };
}
