import {
  type Base64EncodedWireTransaction,
  getBase64EncodedWireTransaction,
  getCompiledTransactionMessageDecoder,
  getSignatureFromTransaction,
  isSolanaError,
  type Signature,
  SOLANA_ERROR__JSON_RPC__SERVER_ERROR_SEND_TRANSACTION_PREFLIGHT_FAILURE,
  SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR,
  SOLANA_ERROR__TRANSACTION_ERROR__BLOCKHASH_NOT_FOUND,
  type Transaction,
} from "@solana/kit";
import { UserRejectedRequestError } from "viem";
import type { SolanaAddress } from "../address";
import { isSolana, type NetworkId, type SolanaId } from "../networks";
import { NotAccepted } from "../send";
import type { Engine } from "../source";
import { isSolanaDraft, type SolanaDraft, type TransferDraft } from "../transfer";
import { planTransfer, toTransaction, type Transfer } from "./facts";
import { type SolanaRpc, solanaReaderFor } from "./rpc";
import { type SignedTransaction, waitForSolana } from "./track";

/** What the site needs from a wallet for Solana. It only signs, and the site sends. */
export type SolanaSigner = {
  /** The wallet can change the transaction a little, so the result is what counts. */
  signTransaction(transaction: Transaction): Promise<Pick<Transaction, "messageBytes" | "signatures">>;
  /** Wallets look at a transaction on the network that the page names, and warn if it does not fit. */
  switchTo(id: SolanaId): Promise<void>;
};

/** Far more than a transfer of SOL costs here, because prices can go up between now and signing. */
const KEPT_FOR_FEES = 100_000n;
/** For this many blocks the network takes a new transaction. It is a little over a minute. */
const LIFETIME = 150n;

/** Transfers on Solana. */
export function solanaEngine(
  address: SolanaAddress,
  signer: () => SolanaSigner,
  readerFor: (id: SolanaId) => SolanaRpc = solanaReaderFor,
): Engine {
  /** What the check has tried last for a draft is what the wallet gets to sign. */
  const plans = new WeakMap<TransferDraft, Transfer>();
  /** The transactions of this visit that are still on their way, to send them again. */
  const signed = new Map<string, SignedTransaction>();

  const plan = async (draft: TransferDraft) => {
    const own = asSolana(draft);
    const made = await planTransfer(readerFor(own.token.chainId), own);
    plans.set(draft, made);
    return made;
  };

  return {
    readFacts: async (draft) => (await plan(draft)).facts,

    async readSpendable(token) {
      if (token.address !== null) return token.balance;
      const rpc = readerFor(asSolanaId(token.chainId));
      const [{ value: balance }, smallest] = await Promise.all([
        rpc.getBalance(address, { commitment: "confirmed" }).send(),
        rpc.getMinimumBalanceForRentExemption(0n).send(),
      ]);
      const reserve = smallest + KEPT_FOR_FEES;
      return balance > reserve ? balance - reserve : 0n;
    },

    switchTo: async (id) => signer().switchTo(asSolanaId(id)),

    async sign(draft) {
      const rpc = readerFor(asSolana(draft).token.chainId);
      const { instructions } = plans.get(draft) ?? (await plan(draft));
      const { value: lifetime } = await rpc.getLatestBlockhash({ commitment: "confirmed" }).send();
      const transaction = await signer().signTransaction(toTransaction(address, instructions, lifetime)).catch(sayDeclined);

      const hash = getSignatureFromTransaction(transaction);
      const wire = getBase64EncodedWireTransaction(transaction);
      // A wallet can renew the transaction, if somebody takes a while to read what it shows.
      const { lifetimeToken } = getCompiledTransactionMessageDecoder().decode(transaction.messageBytes);
      const lastBlock =
        lifetimeToken === lifetime.blockhash
          ? lifetime.lastValidBlockHeight
          : (await rpc.getBlockHeight({ commitment: "confirmed" }).send()) + LIFETIME;

      await send(rpc, wire);
      signed.set(hash, wire);
      return { hash, lastBlock: Number(lastBlock) };
    },

    waitForLanding: (sent, { signal }) =>
      waitForSolana(readerFor(asSolanaId(sent.token.chainId)), sent.hash as Signature, {
        lastBlock: sent.lastBlock,
        wire: signed.get(sent.hash),
        signal,
      }),
  };
}

/** Wallets have many words for "no", and not all of them send the number that stands for it. */
function sayDeclined(error: unknown): never {
  const { code, message = "" } = (error ?? {}) as { code?: unknown; message?: string };
  if (code === 4001 || /reject|declin|denied|cancel/i.test(message)) throw new UserRejectedRequestError(error as Error);
  throw error;
}

async function send(rpc: SolanaRpc, wire: Base64EncodedWireTransaction): Promise<void> {
  try {
    await rpc.sendTransaction(wire, { encoding: "base64", preflightCommitment: "confirmed" }).send();
  } catch (error) {
    if (isSolanaError(error, SOLANA_ERROR__JSON_RPC__SERVER_ERROR_SEND_TRANSACTION_PREFLIGHT_FAILURE)) {
      const isTooLate = isSolanaError(error.cause, SOLANA_ERROR__TRANSACTION_ERROR__BLOCKHASH_NOT_FOUND);
      throw new NotAccepted(
        isTooLate
          ? "Solana only waits about a minute for an approval, and that was over. Nothing was sent. Try again."
          : "Solana refused the transaction that your wallet signed. Nothing was sent. Look at the result again.",
      );
    }
    if (isSolanaError(error, SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR) && error.context.statusCode < 500) {
      throw new NotAccepted("This site did not pass the transaction on. Nothing was sent. Reload the page and try again.");
    }
    // Nobody knows if it got through. From here on it is followed, and sent again until it lands or expires.
  }
}

/** The form only offers what fits together. If it ever does not, nothing may be signed. */
function asSolana(draft: TransferDraft): SolanaDraft {
  if (!isSolanaDraft(draft)) throw new Error("An address does not belong to this network.");
  return draft;
}

function asSolanaId(id: NetworkId): SolanaId {
  if (!isSolana(id)) throw new Error("This network needs an account that starts with 0x.");
  return id;
}
