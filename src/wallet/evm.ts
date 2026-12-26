import type { Config } from "wagmi";
import { getConnection, sendTransaction, switchChain } from "wagmi/actions";
import type { EvmAddress } from "./address";
import { readFacts } from "./facts";
import { transferFee } from "./fee";
import { type EvmId, isSolana, type NetworkId } from "./networks";
import { readerFor } from "./reader";
import { requestOf } from "./sent";
import type { Engine } from "./source";
import { findNonce, waitForLanding } from "./track";
import { type EvmDraft, isEvmDraft, toRequest, type TransferDraft } from "./transfer";

/** Transfers on Ethereum and on the networks that work like it. wagmi talks to the wallet. */
export function evmEngine(config: Config, address: EvmAddress): Engine {
  return {
    async readFacts(draft) {
      const own = asEvm(draft);
      return readFacts(readerFor(own.token.chainId), own);
    },

    async readSpendable(token) {
      if (token.address !== null) return token.balance;
      const chainId = asEvmId(token.chainId);
      const client = readerFor(chainId);
      const [balance, fee] = await Promise.all([
        client.getBalance({ address }),
        transferFee(client, { from: address, to: address, token: { ...token, chainId, address: null }, amount: 1n }, 21_000n),
      ]);
      // Fees can go up between now and signing.
      const reserve = fee * 2n;
      return balance > reserve ? balance - reserve : 0n;
    },

    async switchTo(id) {
      const chainId = asEvmId(id);
      if (getConnection(config).chainId !== chainId) await switchChain(config, { chainId });
    },

    async sign(draft) {
      const own = asEvm(draft);
      return { hash: await sendTransaction(config, { account: address, chainId: own.token.chainId, ...toRequest(own) }) };
    },

    waitForLanding(sent, { signal, onNonce }) {
      const client = readerFor(asEvmId(sent.token.chainId));
      const request = requestOf(sent);
      if (request.nonce === undefined) {
        void findNonce(client, request.hash, signal).then((nonce) => nonce !== undefined && onNonce(nonce));
      }
      return waitForLanding(client, request, signal);
    },
  };
}

/** The form only offers what fits together. If it ever does not, nothing may be signed. */
function asEvm(draft: TransferDraft): EvmDraft {
  if (!isEvmDraft(draft)) throw new Error("An address does not belong to this network.");
  return draft;
}

function asEvmId(id: NetworkId): EvmId {
  if (isSolana(id)) throw new Error("This network needs a Solana account.");
  return id;
}
