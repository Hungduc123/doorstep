import type { Address, Hash, PublicClient, ReplacementReason } from "viem";
import type { TransactionId } from "./transfer";

/** A transaction on Ethereum, or on a network that works like it. */
export type SentRequest = {
  hash: Hash;
  from: Address;
  to: Address;
  value: bigint;
  data?: `0x${string}`;
  /** Unknown until the network has seen the transaction. */
  nonce?: number;
};

/**
 * How a sent transaction ended. `hash` is the one that made it into a block. One
 * that is "expired" never will: Solana only takes a transaction for about a minute.
 */
export type Landing = { status: "confirmed" | "failed" | "cancelled" | "replaced" | "expired"; hash: TransactionId };

/**
 * Waits until the transaction is in a block, for as long as it takes.
 *
 * People can speed up or cancel a transaction inside their wallet. The first
 * hash then never appears, so the sender's nonce is followed instead. With a
 * stored nonce this also works after the page was closed in between.
 */
export async function waitForLanding(client: PublicClient, sent: SentRequest, signal?: AbortSignal): Promise<Landing> {
  for (;;) {
    try {
      return await waitOnce(client, sent, signal);
    } catch (error) {
      if (signal?.aborted) throw error;
      // The connection dropped. The transaction does not care, so keep looking.
      await pause(client.pollingInterval);
    }
  }
}

const pause = (time: number) => new Promise((resolve) => setTimeout(resolve, time));

async function waitOnce(client: PublicClient, sent: SentRequest, signal?: AbortSignal): Promise<Landing> {
  let replacement: ReplacementReason | undefined;
  const receipt = await client.waitForTransactionReceipt({
    hash: sent.hash,
    timeout: 0,
    signal,
    replacement:
      sent.nonce === undefined
        ? undefined
        : { from: sent.from, nonce: sent.nonce, to: sent.to, value: sent.value, input: sent.data ?? "0x" },
    onReplaced: ({ reason }) => (replacement = reason),
  });
  const hash = receipt.transactionHash;
  if (replacement === "cancelled" || replacement === "replaced") return { status: replacement, hash };
  return { status: receipt.status === "success" ? "confirmed" : "failed", hash };
}

/** The nonce the wallet picked. A wallet may take a moment to pass the transaction on. */
export async function findNonce(client: PublicClient, hash: Hash, signal: AbortSignal): Promise<number | undefined> {
  for (let attempt = 0; attempt < 10 && !signal.aborted; attempt++) {
    const transaction = await client.getTransaction({ hash }).catch(() => undefined);
    if (transaction) return transaction.nonce;
    await pause(1_500);
  }
}
