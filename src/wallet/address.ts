import { type Address, getAddress, isAddress, isAddressEqual } from "viem";

export type AddressReading =
  | { ok: true; address: Address }
  | { ok: false; problem: "empty" | "name" | "not-an-address" | "typo" }
  | { ok: false; problem: "length"; characters: number };

export function readAddress(text: string): AddressReading {
  const typed = text.trim();
  if (!typed) return { ok: false, problem: "empty" };
  if (/^[^\s]+\.[a-z]{2,}$/i.test(typed)) return { ok: false, problem: "name" };
  if (!/^0x[0-9a-f]*$/i.test(typed)) return { ok: false, problem: "not-an-address" };
  if (typed.length !== 42) return { ok: false, problem: "length", characters: typed.length - 2 };

  // Mixed capitals carry a checksum (EIP-55). If it is wrong, a character is wrong.
  const digits = typed.slice(2);
  const hasChecksum = digits !== digits.toLowerCase() && digits !== digits.toUpperCase();
  if (hasChecksum && !isAddress(typed)) return { ok: false, problem: "typo" };
  return { ok: true, address: getAddress(`0x${digits.toLowerCase()}`) };
}

export const shortAddress = (address: Address) => `${address.slice(0, 6)}…${address.slice(-4)}`;

/** The address without 0x, in ten groups that are easy to read out loud. */
export const inGroups = (address: Address): string[] => address.slice(2).match(/.{4}/g)!;

const NOBODY: readonly Address[] = [
  "0x0000000000000000000000000000000000000000",
  "0x000000000000000000000000000000000000dEaD",
];

/** Nobody has the key to these. New tokens come from there, and nothing that is sent there comes back. */
export const isNobody = (address: Address) => NOBODY.some((nobody) => isAddressEqual(nobody, address));

export type SavedAddress = { name: string; address: Address };

/** An address this browser has seen before. Past recipients may have no name. */
export type KnownAddress = { name: string | null; address: Address };

export function findKnown(address: Address, known: readonly KnownAddress[]): KnownAddress | undefined {
  return known.find((entry) => isAddressEqual(entry.address, address));
}

/**
 * Finds a known address that this one could be mistaken for.
 *
 * Wallets shorten addresses to their first and last characters. Scammers make
 * addresses that match there and put them in your history, hoping that you copy
 * the wrong one. Six matching characters happen by accident about once in six
 * million pairs, so a match is worth a warning.
 */
export function findLookAlike(address: Address, known: readonly KnownAddress[]): KnownAddress | undefined {
  if (findKnown(address, known)) return undefined;
  return known.find((entry) => {
    const { start, end } = matchingEnds(address, entry.address);
    return start >= 2 && end >= 2 && start + end >= 6;
  });
}

function matchingEnds(a: Address, b: Address): { start: number; end: number } {
  const [first, second] = [a.slice(2).toLowerCase(), b.slice(2).toLowerCase()];
  let start = 0;
  while (start < 40 && first[start] === second[start]) start++;
  let end = 0;
  while (end < 40 && first[39 - end] === second[39 - end]) end++;
  return { start, end };
}

/** True at each of the 40 positions where the two addresses are not the same. */
export function differences(a: Address, b: Address): boolean[] {
  const [first, second] = [a.slice(2).toLowerCase(), b.slice(2).toLowerCase()];
  return Array.from(first, (character, index) => character !== second[index]);
}
