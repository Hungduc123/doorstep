import { type Address, getAddress, type Hash, isAddress, isHash } from "viem";
import type { SavedAddress } from "./address";
import { readLogo } from "./logo";
import { isNetworkId, type NetworkId } from "./networks";
import type { MovedNft } from "./nft";
import { readPicture } from "./picture";
import { createSavedStore } from "./store";
import type { Token } from "./token";
import type { Landing, SentRequest } from "./track";
import { toRequest, type TransferDraft } from "./transfer";

/** A transfer that left the wallet. Everything in it can be written as JSON. */
export type SentTransfer = {
  /** The first hash. It stays the same when the wallet replaces the transaction. */
  id: Hash;
  hash: Hash;
  nonce?: number;
  status: "pending" | Landing["status"];
  sentAt: number;
  from: Address;
  to: Address;
  amount: string;
  token: Pick<Token, "chainId" | "address" | "symbol" | "decimals" | "logo">;
  /** Set when it was an NFT, like in a draft. */
  nft?: MovedNft;
};

export function sentTransfer(draft: TransferDraft, hash: Hash, sentAt: number): SentTransfer {
  const { chainId, address, symbol, decimals, logo } = draft.token;
  return {
    id: hash,
    hash,
    status: "pending",
    sentAt,
    from: draft.from,
    to: draft.to,
    amount: draft.amount.toString(),
    token: { chainId, address, symbol, decimals, logo },
    ...(draft.nft && { nft: draft.nft }),
  };
}

/** The transaction as it was signed, rebuilt from what was saved. */
export function requestOf(sent: SentTransfer): SentRequest {
  const { hash, from, to, nonce, nft } = sent;
  return { hash, from, nonce, ...toRequest({ from, to, token: sent.token as Token, amount: BigInt(sent.amount), nft }) };
}

const MAX_SAVED = 50;

export const addSent = (sent: SentTransfer) => (list: SentTransfer[]) => [sent, ...list].slice(0, MAX_SAVED);

export const changeSent = (id: Hash, change: Partial<SentTransfer>) => (list: SentTransfer[]) =>
  list.map((sent) => (sent.id === id ? { ...sent, ...change } : sent));

export const saveAddress = (entry: SavedAddress) => (list: SavedAddress[]) => [
  ...list.filter((other) => other.address !== entry.address),
  entry,
];

export const renameAddress = (address: Address, name: string) => (list: SavedAddress[]) =>
  list.map((entry) => (entry.address === address ? { ...entry, name } : entry));

export const forgetAddress = (address: Address) => (list: SavedAddress[]) =>
  list.filter((entry) => entry.address !== address);

export const savedAddresses = createSavedStore<SavedAddress[]>("doorstep.addresses", [], readAddresses);
export const sentTransfers = createSavedStore<SentTransfer[]>("doorstep.sent", [], readSent);
/** Tokens that are worth less than a cent stay out of sight until somebody asks for them. */
export const showSmall = createSavedStore<boolean>("doorstep.show-small", false, (json) => json === true);

type Loose = Record<string, unknown>;
const isObject = (value: unknown): value is Loose => typeof value === "object" && value !== null;
const isPlainAddress = (value: unknown): value is Address =>
  typeof value === "string" && isAddress(value, { strict: false });

export function readAddresses(json: unknown): SavedAddress[] {
  if (!Array.isArray(json)) return [];
  return json.flatMap((entry) =>
    isObject(entry) && typeof entry.name === "string" && isPlainAddress(entry.address)
      ? [{ name: entry.name, address: getAddress(entry.address) }]
      : [],
  );
}

const STATUSES: readonly unknown[] = ["pending", "confirmed", "failed", "cancelled", "replaced"];

export function readSent(json: unknown): SentTransfer[] {
  if (!Array.isArray(json)) return [];
  const list = json.filter((entry): entry is SentTransfer => {
    if (!isObject(entry) || !isObject(entry.token)) return false;
    const { token } = entry;
    return (
      [entry.id, entry.hash].every((hash) => typeof hash === "string" && isHash(hash)) &&
      STATUSES.includes(entry.status) &&
      typeof entry.sentAt === "number" &&
      (entry.nonce === undefined || typeof entry.nonce === "number") &&
      isPlainAddress(entry.from) &&
      isPlainAddress(entry.to) &&
      typeof entry.amount === "string" &&
      /^\d+$/.test(entry.amount) &&
      isNetworkId(token.chainId as NetworkId) &&
      (token.address === null || isPlainAddress(token.address)) &&
      typeof token.symbol === "string" &&
      typeof token.decimals === "number" &&
      (entry.nft === undefined || (isObject(entry.nft) && isMovedNft(entry.nft) && token.address !== null))
    );
  });
  return list.map((entry) => ({
    ...entry,
    token: { ...entry.token, logo: readLogo(entry.token.logo) },
    ...(entry.nft && { nft: { ...entry.nft, picture: readPictures(entry.nft.picture) } }),
  }));
}

const isMovedNft = ({ tokenId, standard, name, collection, isSpam }: Loose) =>
  typeof tokenId === "string" &&
  /^\d{1,78}$/.test(tokenId) &&
  (standard === "ERC-721" || standard === "ERC-1155") &&
  typeof name === "string" &&
  typeof collection === "string" &&
  typeof isSpam === "boolean";

function readPictures(picture: unknown): MovedNft["picture"] {
  if (!isObject(picture)) return null;
  const [small, large] = [readPicture(picture.small), readPicture(picture.large)];
  return small && large ? { small, large } : null;
}
