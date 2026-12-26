import { type Address as EvmAddress, getAddress, isAddress as isEvmAddress } from "viem";
import { isAddress as isSolanaAddress, type Address as KitAddress } from "@solana/kit";
import type { Kind } from "./networks";

export type { EvmAddress };
export type SolanaAddress = KitAddress;
/** Solana writes addresses in another way, so the text alone tells which kind it is. */
export type Address = EvmAddress | SolanaAddress;

export const isEvm = (address: Address): address is EvmAddress => address.startsWith("0x");
export const kindOfAddress = (address: Address): Kind => (isEvm(address) ? "evm" : "solana");

/** Capitals mean nothing in one kind of address, and are part of the other. */
export const addressKey = (address: Address) => (isEvm(address) ? address.toLowerCase() : address);
export const sameAddress = (a: Address, b: Address) => addressKey(a) === addressKey(b);

/** Reads an address that a program wrote. Null if it is not one. */
export function toAddress(value: unknown): Address | null {
  if (typeof value !== "string") return null;
  if (isEvmAddress(value, { strict: false })) return getAddress(value);
  return isSolanaAddress(value) ? value : null;
}

export const toEvmAddress = (value: unknown): EvmAddress | null => {
  const address = toAddress(value);
  return address && isEvm(address) ? address : null;
};

export const toSolanaAddress = (value: unknown): SolanaAddress | null => {
  const address = toAddress(value);
  return address && !isEvm(address) ? address : null;
};

/** The accounts of one person. An address of one kind is worth nothing on networks of the other. */
export type Accounts = { evm?: EvmAddress; solana?: SolanaAddress };

export const accountsIn = ({ evm, solana }: Accounts): Address[] => [evm, solana].filter((address) => address !== undefined);

export type AddressReading =
  | { ok: true; address: Address }
  | { ok: false; problem: "empty" | "name" | "not-an-address" | "typo" }
  | { ok: false; problem: "length"; characters: number }
  /** A real address, but not for this kind of network. */
  | { ok: false; problem: "other-kind"; kind: Kind };

/** `kind`: what the address has to be. Leave it out to accept both. */
export function readAddress(text: string, kind?: Kind): AddressReading {
  const reading = readAnyAddress(text.trim(), kind);
  const found = reading.ok ? kindOfAddress(reading.address) : null;
  return found && kind && found !== kind ? { ok: false, problem: "other-kind", kind: found } : reading;
}

function readAnyAddress(typed: string, kind?: Kind): AddressReading {
  if (!typed) return { ok: false, problem: "empty" };
  if (/^[^\s]+\.[a-z]{2,}$/i.test(typed)) return { ok: false, problem: "name" };
  if (!/^0x[0-9a-f]*$/i.test(typed)) {
    if (isSolanaAddress(typed)) return { ok: true, address: typed };
    // The same characters, but too few or too many of them.
    const isPart = kind === "solana" && /^[1-9A-HJ-NP-Za-km-z]{25,}$/.test(typed);
    return isPart ? { ok: false, problem: "length", characters: typed.length } : { ok: false, problem: "not-an-address" };
  }
  if (typed.length !== 42) return { ok: false, problem: "length", characters: typed.length - 2 };

  // Mixed capitals carry a checksum (EIP-55). If it is wrong, a character is wrong.
  const digits = typed.slice(2);
  const hasChecksum = digits !== digits.toLowerCase() && digits !== digits.toUpperCase();
  if (hasChecksum && !isEvmAddress(typed)) return { ok: false, problem: "typo" };
  return { ok: true, address: getAddress(`0x${digits.toLowerCase()}`) };
}

/** Also for the ids of transactions, which are longer. */
export const shortAddress = (address: string) =>
  address.startsWith("0x") ? `${address.slice(0, 6)}…${address.slice(-4)}` : `${address.slice(0, 4)}…${address.slice(-4)}`;

/** What every address starts with says nothing, so it is not part of the groups and comparisons below. */
const START = "0x";
const digitsOf = (address: Address) => (isEvm(address) ? address.slice(START.length) : address);
export const startOf = (address: Address) => (isEvm(address) ? START : "");

/** The address in groups of four that are easy to read out loud. */
export const inGroups = (address: Address): string[] => digitsOf(address).match(/.{1,4}/g)!;

const NOBODY: readonly Address[] = [
  "0x0000000000000000000000000000000000000000",
  "0x000000000000000000000000000000000000dEaD",
  "11111111111111111111111111111111" as SolanaAddress,
  "1nc1nerator11111111111111111111111111111111" as SolanaAddress,
];

/** Nobody has the key to these. New tokens come from there, and nothing that is sent there comes back. */
export const isNobody = (address: Address) => NOBODY.some((nobody) => sameAddress(nobody, address));

export type SavedAddress = { name: string; address: Address };

/** An address this browser has seen before. Past recipients may have no name. */
export type KnownAddress = { name: string | null; address: Address };

export function findKnown(address: Address, known: readonly KnownAddress[]): KnownAddress | undefined {
  return known.find((entry) => sameAddress(entry.address, address));
}

/**
 * Finds a known address that this one could be mistaken for.
 *
 * Wallets shorten addresses to their first and last characters. Scammers make
 * addresses that match there and put them in your history, hoping that you copy
 * the wrong one. Six matching characters happen by accident about once in six
 * million pairs, and on Solana even less, so a match is worth a warning.
 */
export function findLookAlike(address: Address, known: readonly KnownAddress[]): KnownAddress | undefined {
  if (findKnown(address, known)) return undefined;
  return known.find((entry) => {
    if (kindOfAddress(entry.address) !== kindOfAddress(address)) return false;
    const { start, end } = matchingEnds(address, entry.address);
    return start >= 2 && end >= 2 && start + end >= 6;
  });
}

function matchingEnds(a: Address, b: Address): { start: number; end: number } {
  const [first, second] = [a, b].map((address) => digitsOf(addressKey(address) as Address));
  const length = Math.min(first.length, second.length);
  let start = 0;
  while (start < length && first[start] === second[start]) start++;
  let end = 0;
  while (end < length && first.at(-1 - end) === second.at(-1 - end)) end++;
  return { start, end };
}

/**
 * True at each character of `a` that is not the same in `b`. Addresses of Solana
 * can differ in length by one or two, so the second half is compared from the end.
 */
export function differences(a: Address, b: Address): boolean[] {
  const [first, second] = [a, b].map((address) => digitsOf(addressKey(address) as Address));
  return Array.from(first, (character, index) =>
    character !== (index < first.length / 2 ? second[index] : second.at(index - first.length)),
  );
}
