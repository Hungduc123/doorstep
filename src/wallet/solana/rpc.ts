import {
  createDefaultRpcTransport,
  createSolanaRpcFromTransport,
  isSolanaError,
  type Rpc,
  type RpcTransport,
  SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR,
  type SolanaRpcApi,
} from "@solana/kit";
import type { SolanaId } from "../networks";

export type SolanaRpc = Rpc<SolanaRpcApi>;

const PAUSES = [500, 1_000, 2_000];

/** `url`: any server that answers like a Solana node. */
export function solanaRpc(url: string): SolanaRpc {
  const ask = createDefaultRpcTransport({ url });
  // The server says so when Alchemy is busy. Every call here can be made twice, sending included.
  const patiently: RpcTransport = async (config) => {
    for (const pause of PAUSES) {
      try {
        return await ask(config);
      } catch (error) {
        if (config.signal?.aborted || !isPassing(error)) throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, pause));
    }
    return ask(config);
  };
  return createSolanaRpcFromTransport(patiently as typeof ask);
}

const isPassing = (error: unknown) =>
  !isSolanaError(error, SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR) || error.context.statusCode >= 500;

const readers = new Map<SolanaId, SolanaRpc>();

/** Reads Solana through this site's own server, like reader.ts does for the other networks. */
export function solanaReaderFor(id: SolanaId): SolanaRpc {
  const known = readers.get(id);
  if (known) return known;
  const reader = solanaRpc(`/api/rpc/${id}`);
  readers.set(id, reader);
  return reader;
}
