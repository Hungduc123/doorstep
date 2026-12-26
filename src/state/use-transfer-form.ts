import { useMemo, useState } from "react";
import { findKnown, type KnownAddress, type SavedAddress } from "@/wallet/address";
import { type AmountReading, formatAmount, readAmount } from "@/wallet/amount";
import { exampleCases } from "@/wallet/example";
import { canSendOn, type Kind, kindOf } from "@/wallet/networks";
import { contractAsToken, movedNft, type Nft, nftKey } from "@/wallet/nft";
import { type RecipientReading, readRecipient } from "@/wallet/people";
import { type ArrangedTokens, type Token, tokenKey } from "@/wallet/token";
import type { TransferDraft } from "@/wallet/transfer";
import type { OpenWallet } from "./open-wallet";

export type Fields = {
  token: string | null;
  amount: string;
  /** Set while the form is about an NFT. What was there for a token stays, and comes back afterwards. */
  nft: string | null;
  /** How many of that NFT. */
  count: string;
  to: string;
  saveAs: string;
};

const EMPTY: Fields = { token: null, amount: "", nft: null, count: "1", to: "", saveAs: "" };
const FIRST_EXAMPLE: Fields = { ...EMPTY, ...exampleCases[0] };

export type TransferForm = ReturnType<typeof useTransferForm>;

type Around = {
  /** On the networks that are in view. */
  tokens: readonly Token[];
  nfts: readonly Nft[];
  /** What the list on the left shows, in the same order. */
  listed: Pick<ArrangedTokens, "priced" | "test">;
  saved: readonly SavedAddress[];
  known: readonly KnownAddress[];
};

/** What the person has filled in, and what it means. */
export function useTransferForm({ wallet, example }: OpenWallet, { tokens, nfts, listed, saved, known }: Around) {
  const [fields, setFields] = useState(example ? FIRST_EXAMPLE : EMPTY);
  const [touched, setTouched] = useState(false);

  // The example cannot reach a network, so all of its tokens can be "sent".
  const canSend = (candidate: Token) => example !== null || canSendOn(candidate.chainId);
  // Until somebody picks one, the first in the list that can be sent.
  const inOrder = [...listed.priced, ...listed.test];
  const firstToSend = inOrder.find(canSend) ?? null;
  const pickedToken = tokens.find((candidate) => tokenKey(candidate) === fields.token) ?? firstToSend ?? inOrder[0] ?? null;
  const nft = nfts.find((candidate) => nftKey(candidate) === fields.nft) ?? null;
  // An NFT can leave from another device meanwhile. The form must not turn into one that sends a token then.
  const isAboutToken = fields.nft === null;
  const token = useMemo(() => (isAboutToken ? pickedToken : nft && contractAsToken(nft)), [isAboutToken, nft, pickedToken]);
  const amount = readAmount(nft ? fields.count : fields.amount, token?.decimals ?? 18);
  /** Decides which addresses make sense, and which of the two accounts pays. */
  const kind = token ? kindOf(token.chainId) : "evm";
  const from = wallet.accounts[kind];
  const to = readRecipient(fields.to, saved, kind);

  const amountProblem = token && (nft ? explainCount(amount, token.balance) : explainAmount(amount, token));
  const toProblem = explainAddress(to, kind);
  const recipient = to.ok ? to.address : null;
  const value = amount.ok && !amountProblem ? amount.value : null;

  const draft = useMemo<TransferDraft | null>(
    () =>
      token && from && recipient && value !== null
        ? { from, to: recipient, token, amount: value, ...(nft && { nft: movedNft(nft) }) }
        : null,
    [from, nft, recipient, token, value],
  );

  return {
    fields,
    /** True once the person has changed anything. */
    touched,
    change(next: Partial<Fields>) {
      setTouched(true);
      setFields((current) => ({ ...current, ...next }));
    },
    clear() {
      setTouched(true);
      setFields((current) => ({ ...EMPTY, token: current.token }));
    },
    /** What the form sends. For an NFT it is the contract, which no list of tokens has. */
    token,
    nft,
    kind,
    /** False if this copy of the app does not send on the token's network. */
    isOpen: token !== null && canSend(token),
    firstToSend,
    canSend,
    recipient,
    recipientName: recipient ? findKnown(recipient, known)?.name : undefined,
    amountProblem,
    toProblem,
    draft,
  };
}

function explainAmount(reading: AmountReading, token: Token): string | null {
  if (reading.ok) {
    if (reading.value <= token.balance) return null;
    return `That is more than the ${formatAmount(token.balance, token.decimals)} ${token.symbol} you have.`;
  }
  switch (reading.problem) {
    case "empty":
      return "Enter an amount.";
    case "comma":
      return "Use a point for decimals, like 1.5, and leave out commas.";
    case "not-a-number":
      return "Use digits only, like 12.5.";
    case "zero":
      return "Enter more than zero.";
    case "too-many-decimals":
      return `${token.symbol} has at most ${reading.decimals} digits after the point.`;
  }
}

function explainCount(reading: AmountReading, balance: bigint): string | null {
  if (!reading.ok) return reading.problem === "empty" ? "Enter how many." : "Enter a whole number, like 1.";
  return reading.value <= balance ? null : `You have ${formatAmount(balance, 0)} of these.`;
}

function explainAddress(reading: RecipientReading, kind: Kind): string | null {
  if (reading.ok) return null;
  switch (reading.problem) {
    case "empty":
      return "Enter an address, or the name of somebody you saved.";
    case "no-such-name":
      return "You have not saved anybody with this name. Enter their address.";
    case "name":
      return "Names like this do not work here yet. Enter the address itself.";
    case "not-an-address":
      return "An address starts with 0x, followed by digits and the letters a to f.";
    case "other-kind":
      return kind === "solana"
        ? "This address starts with 0x, so it is not on Solana. What you send there would be lost."
        : "This is a Solana address. It does not exist on this network.";
    case "length":
      return kind === "solana"
        ? `An address on Solana has 32 to 44 characters. This one has ${reading.characters}, or a character is wrong.`
        : `An address has 40 characters after 0x. This one has ${reading.characters}.`;
    case "typo":
      return "At least one character in this address is wrong. Copy it again.";
  }
}
