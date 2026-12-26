import "server-only";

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

export const MAX_BODY_BYTES = 64 * 1024;
const MAX_BATCH = 20;

export type RpcCall = { jsonrpc: "2.0"; id: number | string; method: string; params: unknown[] };

/** Rebuilds the request from the parts we know. Returns null if any part is not allowed. */
export function readRpcBody(body: unknown): RpcCall | RpcCall[] | null {
  if (!Array.isArray(body)) return readCall(body);
  if (body.length === 0 || body.length > MAX_BATCH) return null;
  const calls = body.map(readCall);
  return calls.every((call) => call !== null) ? calls : null;
}

function readCall(value: unknown): RpcCall | null {
  if (typeof value !== "object" || value === null) return null;
  const { id, method, params = [] } = value as Record<string, unknown>;
  if (typeof id !== "number" && typeof id !== "string") return null;
  if (typeof method !== "string" || !READS.has(method) || !Array.isArray(params)) return null;
  return { jsonrpc: "2.0", id, method, params };
}
