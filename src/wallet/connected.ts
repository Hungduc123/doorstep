import type { Address, PublicClient } from "viem";
import type { Config } from "wagmi";
import { getConnection, getPublicClient, sendTransaction, switchChain } from "wagmi/actions";
import { readFacts } from "./facts";
import { transferFee } from "./fee";
import type { NetworkId } from "./networks";
import type { Wallet } from "./source";
import { fromJson, type TokenListJson } from "./token";
import { findNonce, waitForLanding } from "./track";
import { toRequest } from "./transfer";

/** The token list could not be read. `problem` is one of the names in server/guard.ts. */
export class TokensError extends Error {
  constructor(readonly problem: string) {
    super(problem);
  }
}

export function connectedWallet(config: Config, address: Address, name: string): Wallet {
  const clientFor = (chainId: NetworkId) => getPublicClient(config, { chainId }) as PublicClient;

  return {
    kind: "connected",
    name,
    address,

    async readTokens(signal) {
      const response = await fetch(`/api/tokens?address=${address}`, { signal }).catch((error: unknown) => {
        throw signal.aborted ? error : new TokensError("offline");
      });
      const body = (await response.json().catch(() => ({}))) as TokenListJson & { problem?: string };
      if (!response.ok) throw new TokensError(body.problem ?? "unreachable");
      return fromJson(body);
    },

    readFacts: (draft) => readFacts(clientFor(draft.token.chainId), draft),

    async readSpendable(token) {
      if (token.address !== null) return token.balance;
      const client = clientFor(token.chainId);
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
      const client = clientFor(chainId);
      if (sent.nonce === undefined) {
        void findNonce(client, sent.hash, signal).then((nonce) => nonce !== undefined && onNonce(nonce));
      }
      return waitForLanding(client, sent, signal);
    },
  };
}
