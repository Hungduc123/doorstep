import type { Address } from "viem";
import { expect, it } from "vitest";
import type { SolanaAddress } from "@/wallet/address";
import { findPeople, peopleByUse, readName, readRecipient } from "@/wallet/people";
import type { SentTransfer } from "@/wallet/sent";

const at = (digit: string): Address => `0x${digit.repeat(40)}`;
const saved = [
  { name: "Mẹ", address: at("1") },
  { name: "Anh Đức", address: at("2") },
  { name: "Mai", address: at("3") },
  { name: "Exchange", address: at("4") },
];
const onSolana = "DNRbnb47E95rS3MxioThHTzBFyaAgpYwyFBG7YzhmSGU" as SolanaAddress;
const names = (list: { name: string }[]) => list.map(({ name }) => name);

it("finds people without accents or capitals, whoever starts with it first", () => {
  expect(names(findPeople(saved, "me"))).toEqual(["Mẹ"]);
  expect(names(findPeople(saved, "DUC"))).toEqual(["Anh Đức"]);
  expect(names(findPeople(saved, "a"))).toEqual(["Anh Đức", "Exchange", "Mai"]);
  expect(names(findPeople(saved, "0x444"))).toEqual(["Exchange"]);
  expect(names(findPeople(saved, " "))).toEqual(["Anh Đức", "Exchange", "Mai", "Mẹ"]);
  expect(findPeople(saved, "nobody")).toEqual([]);
});

it("puts the people first that somebody sent to last, and the others in order", () => {
  const sent = [{ to: at("1"), sentAt: 5 }, { to: at("2"), sentAt: 9 }, { to: at("1"), sentAt: 2 }] as SentTransfer[];
  expect(names(peopleByUse(saved, sent))).toEqual(["Anh Đức", "Mẹ", "Exchange", "Mai"]);
});

it("does not allow two people with the same name", () => {
  expect(readName("  Bà   Nội ", saved, null)).toEqual({ name: "Bà Nội" });
  expect(readName("mai", saved, null)).toEqual({ problem: "taken" });
  expect(readName("mai", saved, at("3"))).toEqual({ name: "mai" });
  expect(readName("You", saved, null)).toEqual({ problem: "taken" });
  expect(readName("  ", saved, null)).toEqual({ problem: "empty" });
});

it("lets one person have an address of each kind", () => {
  expect(readName("mai", saved, onSolana)).toEqual({ name: "mai" });
  expect(readName("mai", [...saved, { name: "Mai", address: onSolana }], at("5"))).toEqual({ problem: "taken" });
});

it("reads a whole name as the address of that person, and never guesses", () => {
  expect(readRecipient("anh duc", saved, "evm")).toEqual({ ok: true, address: at("2") });
  expect(readRecipient("anh", saved, "evm")).toEqual({ ok: false, problem: "no-such-name" });
  expect(readRecipient("0x12", saved, "evm")).toMatchObject({ problem: "length" });
  expect(readRecipient("0x12g", saved, "evm")).toEqual({ ok: false, problem: "not-an-address" });
  expect(readRecipient("mai.eth", saved, "evm")).toEqual({ ok: false, problem: "name" });
});

it("only finds the address that works on the network", () => {
  const both = [...saved, { name: "Mai", address: onSolana }];
  expect(readRecipient("mai", both, "evm")).toEqual({ ok: true, address: at("3") });
  expect(readRecipient("mai", both, "solana")).toEqual({ ok: true, address: onSolana });
  expect(readRecipient("mai", saved, "solana")).toEqual({ ok: false, problem: "no-such-name" });
  expect(readRecipient(at("3"), both, "solana")).toEqual({ ok: false, problem: "other-kind", kind: "evm" });
  expect(readRecipient(onSolana, both, "evm")).toEqual({ ok: false, problem: "other-kind", kind: "solana" });
});
