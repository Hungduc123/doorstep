import { type Chain, createPublicClient, http, type PublicClient } from "viem";
import { type EvmId, networkById } from "./networks";

const readers = new Map<EvmId, PublicClient>();

/**
 * Reads a network through this site's own server, which holds the Alchemy key.
 * Everything the app shows or checks comes from here. AppKit has connections of
 * its own, and the app does not use them.
 */
export function readerFor(chainId: EvmId): PublicClient {
  const known = readers.get(chainId);
  if (known) return known;
  const reader = createPublicClient({
    chain: networkById(chainId) as Chain,
    transport: http(`/api/rpc/${chainId}`, { batch: { batchSize: 20 } }),
  }) as PublicClient;
  readers.set(chainId, reader);
  return reader;
}
