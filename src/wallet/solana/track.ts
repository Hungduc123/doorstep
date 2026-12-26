import type { Base64EncodedWireTransaction, Signature } from "@solana/kit";
import type { Landing } from "../track";
import type { SolanaRpc } from "./rpc";

export type SignedTransaction = Base64EncodedWireTransaction;

type Options = {
  /** The block after which it cannot land any more. Unknown for something that was saved without it. */
  lastBlock?: number;
  /** Known until the page is closed. */
  wire?: SignedTransaction;
  signal: AbortSignal;
  /** In milliseconds. */
  every?: number;
};

const SEND_AGAIN_EVERY = 3;
/** Nodes do not all know the same blocks at the same moment. This many more make sure of it. */
const MARGIN = 40n;

/**
 * Waits until the transaction is in a block, or can never be in one. Nodes forget
 * a transaction when they are busy, so it is sent again and again. That is safe:
 * the network takes the same one only once.
 */
export async function waitForSolana(rpc: SolanaRpc, hash: Signature, { lastBlock, wire, signal, every = 2_000 }: Options): Promise<Landing> {
  for (let round = 1; ; round++) {
    signal.throwIfAborted();
    try {
      // The height comes first. Asked the other way around, it could land between the two answers.
      const height = await rpc.getBlockHeight({ commitment: "confirmed" }).send({ abortSignal: signal });
      const { value } = await rpc.getSignatureStatuses([hash], { searchTransactionHistory: true }).send({ abortSignal: signal });
      const status = value[0];
      if (status && status.confirmationStatus !== "processed") return { status: status.err ? "failed" : "confirmed", hash };
      if (!status && lastBlock !== undefined && height > BigInt(lastBlock) + MARGIN) return { status: "expired", hash };
      if (!status && wire && round % SEND_AGAIN_EVERY === 0) await send(rpc, wire);
    } catch (error) {
      if (signal.aborted) throw error;
      // The connection dropped. The transaction does not care, so keep looking.
    }
    await new Promise((resolve) => setTimeout(resolve, every));
  }
}

const send = (rpc: SolanaRpc, wire: SignedTransaction) =>
  rpc.sendTransaction(wire, { encoding: "base64", skipPreflight: true }).send();
