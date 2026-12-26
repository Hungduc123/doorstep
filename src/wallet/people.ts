import { type Address, isAddressEqual } from "viem";
import { type AddressReading, readAddress, type SavedAddress } from "./address";
import type { SentTransfer } from "./sent";

export const MAX_NAME = 24;

/** The app uses this name for the person's own address. */
const TAKEN = ["you"];

/** Leaves out capitals and accents, so that "me" finds "Mẹ" and "duc" finds "Đức". */
const plain = (text: string) =>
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

/** The people somebody sent to last. New names fill up the places that are left, newest first. */
export function recentPeople(saved: readonly SavedAddress[], sent: readonly SentTransfer[], count: number): SavedAddress[] {
  const lastSent = ({ address }: SavedAddress) =>
    sent.reduce((latest, transfer) => (isAddressEqual(transfer.to, address) ? Math.max(latest, transfer.sentAt) : latest), 0);
  return saved
    .map((person, index) => ({ person, index, at: lastSent(person) }))
    .sort((a, b) => b.at - a.at || b.index - a.index)
    .slice(0, count)
    .map(({ person }) => person);
}

export type NameProblem = "empty" | "taken";

/** Two people with the same name are one mistake waiting to happen. */
export function readName(text: string, saved: readonly SavedAddress[], address: Address | null): { name: string } | { problem: NameProblem } {
  const name = text.replace(/\s+/g, " ").trim().slice(0, MAX_NAME);
  if (!name) return { problem: "empty" };
  const isTaken = saved.some((other) => plain(other.name) === plain(name) && !(address && isAddressEqual(other.address, address)));
  return isTaken || TAKEN.includes(plain(name)) ? { problem: "taken" } : { name };
}

export type RecipientReading = AddressReading | { ok: false; problem: "no-such-name" };

/** Reads the "To" field: an address, or the exact name of somebody who is saved. */
export function readRecipient(text: string, saved: readonly SavedAddress[]): RecipientReading {
  const reading = readAddress(text);
  if (reading.ok || reading.problem !== "not-an-address" || /^0x/i.test(text.trim())) return reading;
  const person = saved.find(({ name }) => plain(name) === plain(text));
  return person ? { ok: true, address: person.address } : { ok: false, problem: "no-such-name" };
}
