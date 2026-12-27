import { findKnown, findLookAlike, isNobody, type KnownAddress, sameAddress } from "./address";
import type { TransferDraft } from "./transfer";

/** Why the network would refuse a transfer. */
export type Refusal = {
  kind:
    | "balance"
    | "paused"
    | "blocked"
    | "receiver"
    | "too-little"
    | "leaves-too-little"
    /** An NFT that is for sale, staked, or was never made to move. */
    | "locked"
    /** The proof for a compressed NFT is too long, or does not fit any more. */
    | "too-large"
    | "old-proof"
    | "no-reason"
    | "other";
  /** The contract's own words, when it gave any. */
  words?: string;
};

/** What the network said about a transfer that has not been signed yet. */
export type TransferFacts = {
  refusal: Refusal | null;
  /** "tried": balances come from a trial run. "worked-out": the network cannot do trial runs. */
  source: "tried" | "worked-out";
  sender: { before: bigint; after: bigint };
  recipient: {
    before: bigint;
    after: bigint;
    isContract: boolean;
    isUsed: boolean;
    /** Set for an address that is no account of anybody, such as a program or a token itself. */
    isNoWallet?: boolean;
  };
  /** The most the network can charge, in its own coin. */
  fee: bigint;
  /** On Solana somebody has to pay for the place where the recipient keeps a token. The network holds on to it. */
  deposit?: bigint;
  /** The sender's balance of the network's own coin, which pays the fee. */
  coins: bigint;
};

/** stop: cannot be sent. confirm: the person has to agree first. note: good to know. */
export type Level = "stop" | "confirm" | "note";

export type Finding =
  | { id: "refused"; level: "stop"; refusal: Refusal }
  | { id: "nothing-arrives"; level: "stop" }
  | { id: "no-money-for-fee"; level: "stop"; missing: bigint }
  | { id: "nobody-there"; level: "stop" }
  | { id: "token-contract"; level: "stop" }
  | { id: "no-wallet"; level: "stop" }
  | { id: "look-alike"; level: "confirm"; known: KnownAddress }
  | { id: "less-arrives"; level: "confirm"; arrives: bigint }
  | { id: "contract"; level: "confirm" | "note" }
  | { id: "yourself"; level: "note" }
  | { id: "unused-address"; level: "note" }
  | { id: "no-coins-left"; level: "note" }
  | { id: "worked-out"; level: "note" };

const LEVELS: readonly Level[] = ["stop", "confirm", "note"];

export function judge(draft: TransferDraft, facts: TransferFacts, known: readonly KnownAddress[]): Finding[] {
  const { from, to, token, amount } = draft;
  const findings: Finding[] = [];
  const toYourself = sameAddress(from, to);
  const isCoin = token.address === null;
  const saved = findKnown(to, known);
  const lookAlike = findLookAlike(to, known);

  if (isNobody(to)) findings.push({ id: "nobody-there", level: "stop" });
  if (token.address && sameAddress(token.address, to)) findings.push({ id: "token-contract", level: "stop" });
  else if (facts.recipient.isNoWallet && !isNobody(to)) findings.push({ id: "no-wallet", level: "stop" });

  const needed = facts.fee + (facts.deposit ?? 0n) + (isCoin ? amount : 0n);
  if (facts.refusal) {
    findings.push({ id: "refused", level: "stop", refusal: facts.refusal });
  } else {
    if (facts.coins < needed) {
      findings.push({ id: "no-money-for-fee", level: "stop", missing: needed - facts.coins });
    } else if (isCoin && facts.coins - needed < facts.fee) {
      findings.push({ id: "no-coins-left", level: "note" });
    }
    if (!toYourself) {
      const arrives = facts.recipient.after - facts.recipient.before;
      if (arrives <= 0n) findings.push({ id: "nothing-arrives", level: "stop" });
      else if (arrives < amount) findings.push({ id: "less-arrives", level: "confirm", arrives });
    }
    if (facts.source === "worked-out") findings.push({ id: "worked-out", level: "note" });
  }

  if (lookAlike) findings.push({ id: "look-alike", level: "confirm", known: lookAlike });
  if (toYourself) findings.push({ id: "yourself", level: "note" });
  else if (facts.recipient.isContract) findings.push({ id: "contract", level: isCoin || saved ? "note" : "confirm" });
  else if (!facts.recipient.isUsed) findings.push({ id: "unused-address", level: "note" });

  return findings.sort((a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level));
}

export const strictestLevel = (findings: readonly Finding[]): Level | null => findings[0]?.level ?? null;

export type Change = "new-warning" | "less-arrives" | "higher-fee";

/**
 * Compares what the person saw with a second look, taken just before signing.
 * Small moves are normal. A result that got worse has to be shown again first.
 */
export function whatGotWorse(
  shown: { facts: TransferFacts; findings: readonly Finding[] },
  latest: { facts: TransferFacts; findings: readonly Finding[] },
): Change[] {
  const changes: Change[] = [];
  const seen = new Set(shown.findings.map((finding) => finding.id));
  if (latest.findings.some((finding) => finding.level !== "note" && !seen.has(finding.id))) changes.push("new-warning");

  const arrived = shown.facts.recipient.after - shown.facts.recipient.before;
  const arrives = latest.facts.recipient.after - latest.facts.recipient.before;
  if (!latest.facts.refusal && arrives * 100n < arrived * 99n) changes.push("less-arrives");
  if (latest.facts.fee * 2n > shown.facts.fee * 3n) changes.push("higher-fee");
  return changes;
}
