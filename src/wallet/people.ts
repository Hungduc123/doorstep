import { type Address, type AddressReading, kindOfAddress, readAddress, sameAddress, type SavedAddress } from "./address";
import type { Kind } from "./networks";
import type { SentTransfer } from "./sent";

export const MAX_NAME = 24;

/** The app uses this name for the person's own address. */
const TAKEN = ["you"];

/** Leaves out capitals and accents, so that "me" finds "Mẹ" and "duc" finds "Đức". */
export const plain = (text: string) =>
  text.normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/gi, "d").toLowerCase().trim();

const byName = (a: SavedAddress, b: SavedAddress) => a.name.localeCompare(b.name);

/** Everybody whose name or address fits what was typed. Names that start with it come first. */
export function findPeople(saved: readonly SavedAddress[], text: string): SavedAddress[] {
  const search = plain(text);
  if (!search) return saved.toSorted(byName);
  const rank = ({ name, address }: SavedAddress) => {
    const words = plain(name);
    if (words.startsWith(search)) return 0;
    if (words.includes(` ${search}`)) return 1;
    if (words.includes(search)) return 2;
    return search.length >= 3 && address.toLowerCase().includes(search) ? 3 : -1;
  };
  return saved
    .map((person) => ({ person, rank: rank(person) }))
    .filter((entry) => entry.rank >= 0)
    .sort((a, b) => a.rank - b.rank || byName(a.person, b.person))
    .map((entry) => entry.person);
}

/** The people somebody sent to last come first, and then everybody else by name. */
export function peopleByUse(saved: readonly SavedAddress[], sent: readonly SentTransfer[]): SavedAddress[] {
  const lastSent = ({ address }: SavedAddress) =>
    sent.reduce((latest, transfer) => (sameAddress(transfer.to, address) ? Math.max(latest, transfer.sentAt) : latest), 0);
  return saved
    .map((person) => ({ person, at: lastSent(person) }))
    .sort((a, b) => b.at - a.at || byName(a.person, b.person))
    .map(({ person }) => person);
}

export type NameProblem = "empty" | "taken";

/**
 * Two people with the same name are one mistake waiting to happen. One person can
 * have two addresses, though: one that starts with 0x and one on Solana.
 */
export function readName(text: string, saved: readonly SavedAddress[], address: Address | null): { name: string } | { problem: NameProblem } {
  const name = text.replace(/\s+/g, " ").trim().slice(0, MAX_NAME);
  if (!name) return { problem: "empty" };
  const isTaken = saved.some(
    (other) =>
      plain(other.name) === plain(name) &&
      !(address && (sameAddress(other.address, address) || kindOfAddress(other.address) !== kindOfAddress(address))),
  );
  return isTaken || TAKEN.includes(plain(name)) ? { problem: "taken" } : { name };
}

export type RecipientReading = AddressReading | { ok: false; problem: "no-such-name" };

/**
 * Reads the "To" field: an address, or the exact name of somebody who is saved.
 * Only addresses of this kind can receive anything on the network in question.
 */
export function readRecipient(text: string, saved: readonly SavedAddress[], kind: Kind): RecipientReading {
  const reading = readAddress(text, kind);
  if (reading.ok || reading.problem !== "not-an-address" || /^0x/i.test(text.trim())) return reading;
  const person = saved.find(({ name, address }) => plain(name) === plain(text) && kindOfAddress(address) === kind);
  return person ? { ok: true, address: person.address } : { ok: false, problem: "no-such-name" };
}
