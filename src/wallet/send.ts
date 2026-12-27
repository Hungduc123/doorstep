import { BaseError, ResourceUnavailableRpcError, UserRejectedRequestError } from "viem";
import type { KnownAddress } from "./address";
import { type Change, type Finding, judge, strictestLevel, type TransferFacts, whatGotWorse } from "./check";
import type { Engine, Signed } from "./source";
import type { TransactionId, TransferDraft } from "./transfer";

export type Checked = { facts: TransferFacts; findings: Finding[] };

/** Where a transfer is between pressing "Send" and having a hash. */
export type SendStage =
  | { at: "editing" }
  | { at: "checking" }
  | { at: "changed"; changes: Change[]; latest: Checked }
  | { at: "switching" }
  | { at: "signing" }
  | { at: "declined" }
  | { at: "problem"; message: string }
  | { at: "sent"; id: TransactionId };

type Order = {
  wallet: Engine;
  draft: TransferDraft;
  /** The result that was on screen when the person pressed "Send". */
  shown: Checked;
  known: readonly KnownAddress[];
  /** Stops the order, as long as the wallet has not been asked. */
  signal?: AbortSignal;
  onStage(stage: SendStage): void;
  /** Called as soon as the transaction is out, even if nobody is watching the screen. */
  onSent(signed: Signed): void;
};

/**
 * Checks once more, then asks the wallet to sign. The person can take minutes
 * between reading the result and pressing "Send", and a lot can happen on a
 * network in that time.
 */
export async function sendTransfer({ wallet, draft, shown, known, signal, onStage, onSent }: Order): Promise<void> {
  onStage({ at: "checking" });
  let latest: Checked;
  try {
    const facts = await wallet.readFacts(draft);
    if (signal?.aborted) return;
    latest = { facts, findings: judge(draft, facts, known) };
  } catch {
    if (signal?.aborted) return;
    return onStage({ at: "problem", message: "The last check did not get through. Nothing was sent. Try again." });
  }
  const changes = whatGotWorse(shown, latest);
  if (changes.length > 0 || strictestLevel(latest.findings) === "stop") {
    return onStage({ at: "changed", changes, latest });
  }

  try {
    onStage({ at: "switching" });
    await wallet.switchTo(draft.token.chainId);
    onStage({ at: "signing" });
    const signed = await wallet.sign(draft);
    onSent(signed);
    onStage({ at: "sent", id: signed.hash });
  } catch (error) {
    onStage(hasCause(error, UserRejectedRequestError) ? { at: "declined" } : { at: "problem", message: explain(error) });
  }
}

const hasCause = (error: unknown, type: new (...args: never[]) => Error) =>
  error instanceof type || (error instanceof BaseError && Boolean(error.walk((cause) => cause instanceof type)));

/** The network turned down what the wallet had signed. The message is for the person. */
export class NotAccepted extends Error {}

function explain(error: unknown): string {
  if (error instanceof NotAccepted) return error.message;
  if (hasCause(error, ResourceUnavailableRpcError)) {
    return "Your wallet already has a request open. Answer that one first, then try again.";
  }
  // What comes from a wallet on a phone is not always an Error, but it does have a message.
  const { message } = (error ?? {}) as { message?: unknown };
  const reason = error instanceof BaseError ? error.shortMessage : typeof message === "string" ? message : "";
  return reason ? `Your wallet reported a problem: ${reason}` : "Your wallet reported a problem and gave no reason.";
}
