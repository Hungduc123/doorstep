import type { Address } from "viem";
import type { Config } from "wagmi";
import { getConnection, sendTransaction, switchChain } from "wagmi/actions";
import { readFacts } from "./facts";
import { transferFee } from "./fee";
import { historyFromJson, type HistoryPageJson } from "./history";
import { nftKey, type NftPage } from "./nft";
import { readerFor } from "./reader";
import type { Wallet } from "./source";
import { fromJson, type TokenListJson } from "./token";
import { findNonce, waitForLanding } from "./track";
import { toRequest } from "./transfer";

/** The server could not answer. `problem` is one of the names that it gives in its API routes. */
export class ReadError extends Error {
  constructor(readonly problem: string) {
    super(problem);
  }
}

async function read<T>(path: string, query: Record<string, string>, signal: AbortSignal): Promise<T> {
  const response = await fetch(`${path}?${new URLSearchParams(query)}`, { signal }).catch((error: unknown) => {
    throw signal.aborted ? error : new ReadError("offline");
  });
  const body = (await response.json().catch(() => ({}))) as T & { problem?: string };
  if (!response.ok) throw new ReadError(body.problem ?? "unreachable");
  return body;
}

export function connectedWallet(config: Config, address: Address, name: string): Wallet {
  return {
    kind: "connected",
    name,
    address,

    readTokens: async (signal) => fromJson(await read<TokenListJson>("/api/tokens", { address }, signal)),

    readHistory: async (after, signal) =>
      historyFromJson(
        await read<HistoryPageJson>("/api/history", { address, ...(after ? { after } : {}) }, signal),
      ),

    readNfts: (after, signal) => read<NftPage>("/api/nfts", { address, ...(after ? { after } : {}) }, signal),

    readNftHistory: async (nft, signal) =>
      historyFromJson(await read<HistoryPageJson>("/api/history", { address, nft: nftKey(nft) }, signal)),

    readFacts: (draft) => readFacts(readerFor(draft.token.chainId), draft),

    async readSpendable(token) {
      if (token.address !== null) return token.balance;
      const client = readerFor(token.chainId);
      const [balance, fee] = await Promise.all([
        client.getBalance({ address }),
        transferFee(client, { from: address, to: address, token, amount: 1n }, 21_000n),
      ]);
      // Fees can go up between now and signing.
      const reserve = fee * 2n;
      return balance > reserve ? balance - reserve : 0n;
    },

    async switchTo(chainId) {
      if (getConnection(config).chainId !== chainId) await switchChain(config, { chainId });
    },

    sign: (draft) =>
      sendTransaction(config, { account: address, chainId: draft.token.chainId, ...toRequest(draft) }),

    waitForLanding(chainId, sent, { signal, onNonce }) {
      const client = readerFor(chainId);
      if (sent.nonce === undefined) {
        void findNonce(client, sent.hash, signal).then((nonce) => nonce !== undefined && onNonce(nonce));
      }
      return waitForLanding(client, sent, signal);
    },
  };
}
