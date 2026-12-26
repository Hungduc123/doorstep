import { useMemo, useState } from "react";
import { findKnown, type KnownAddress, type SavedAddress } from "@/wallet/address";
import { type AmountReading, formatAmount, readAmount } from "@/wallet/amount";
import { exampleCases } from "@/wallet/example";
import { canSendOn } from "@/wallet/networks";
import { type RecipientReading, readRecipient } from "@/wallet/people";
import { type ArrangedTokens, type Token, tokenKey } from "@/wallet/token";
import type { TransferDraft } from "@/wallet/transfer";
import type { OpenWallet } from "./open-wallet";

export type Fields = { token: string | null; amount: string; to: string; saveAs: string };

const EMPTY: Fields = { token: null, amount: "", to: "", saveAs: "" };
const FIRST_EXAMPLE: Fields = { ...exampleCases[0], saveAs: "" };

export type TransferForm = ReturnType<typeof useTransferForm>;

type Around = {
  tokens: readonly Token[];
  /** What the list on the left shows, in the same order. */
  listed: Pick<ArrangedTokens, "priced" | "test">;
  saved: readonly SavedAddress[];
  known: readonly KnownAddress[];
};

/** What the person has filled in, and what it means. */
export function useTransferForm({ wallet, example }: OpenWallet, { tokens, listed, saved, known }: Around) {
  const [fields, setFields] = useState(example ? FIRST_EXAMPLE : EMPTY);
  const [touched, setTouched] = useState(false);

  // The example cannot reach a network, so all of its tokens can be "sent".
  const canSend = (candidate: Token) => example !== null || canSendOn(candidate.chainId);
  // Until somebody picks one, the first in the list that can be sent.
  const inOrder = [...listed.priced, ...listed.test];
  const firstToSend = inOrder.find(canSend) ?? null;
  const token = tokens.find((candidate) => tokenKey(candidate) === fields.token) ?? firstToSend ?? inOrder[0] ?? null;
  const amount = readAmount(fields.amount, token?.decimals ?? 18);
  const to = readRecipient(fields.to, saved);

  const amountProblem = token && explainAmount(amount, token);
  const toProblem = explainAddress(to);
  const recipient = to.ok ? to.address : null;
  const value = amount.ok && !amountProblem ? amount.value : null;

  const draft = useMemo<TransferDraft | null>(
    () => (token && recipient && value !== null ? { from: wallet.address, to: recipient, token, amount: value } : null),
    [recipient, token, value, wallet.address],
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
    token,
    /** False if this copy of the app does not send on the token's network. */
    isOpen: token !== null && canSend(token),
    firstToSend,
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

function explainAddress(reading: RecipientReading): string | null {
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
    case "length":
      return `An address has 40 characters after 0x. This one has ${reading.characters}.`;
    case "typo":
      return "At least one character in this address is wrong. Copy it again.";
  }
}
