import { useMemo, useState } from "react";
import { type AddressReading, findKnown, type KnownAddress, readAddress } from "@/wallet/address";
import { type AmountReading, formatAmount, readAmount } from "@/wallet/amount";
import { exampleCases } from "@/wallet/example";
import { canSendOn } from "@/wallet/networks";
import { type Token, tokenKey } from "@/wallet/token";
import type { TransferDraft } from "@/wallet/transfer";
import type { Session } from "./use-session";

export type Fields = { token: string | null; amount: string; to: string; saveAs: string };

const EMPTY: Fields = { token: null, amount: "", to: "", saveAs: "" };
const FIRST_EXAMPLE: Fields = { ...exampleCases[0], saveAs: "" };

export type TransferForm = ReturnType<typeof useTransferForm>;

/** What the person has filled in, and what it means. */
export function useTransferForm({ wallet, example }: Session, tokens: readonly Token[], known: readonly KnownAddress[]) {
  const [fields, setFields] = useState(example ? FIRST_EXAMPLE : EMPTY);
  const [touched, setTouched] = useState(false);

  // The example cannot reach a network, so all of its tokens can be "sent".
  const sendable = useMemo(
    () => (example ? tokens : tokens.filter((token) => canSendOn(token.chainId))),
    [example, tokens],
  );
  const token = sendable.find((candidate) => tokenKey(candidate) === fields.token) ?? sendable[0] ?? null;
  const amount = readAmount(fields.amount, token?.decimals ?? 18);
  const to = readAddress(fields.to);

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
    sendable,
    token,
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

function explainAddress(reading: AddressReading): string | null {
  if (reading.ok) return null;
  switch (reading.problem) {
    case "empty":
      return "Enter an address or pick a saved one.";
    case "name":
      return "Names do not work here yet. Enter the address itself.";
    case "not-an-address":
      return "An address starts with 0x, followed by digits and the letters a to f.";
    case "length":
      return `An address has 40 characters after 0x. This one has ${reading.characters}.`;
    case "typo":
      return "At least one character in this address is wrong. Copy it again.";
  }
}
