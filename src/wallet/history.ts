import { type Address, findLookAlike, type KnownAddress, sameAddress } from "./address";
import type { NetworkId } from "./networks";
import type { MovedNft } from "./nft";
import type { SentTransfer } from "./sent";
import type { Token } from "./token";
import type { TransactionId } from "./transfer";

/** One transfer to or from this wallet, as the network recorded it or as this browser sent it. */
export type Transfer = {
  id: string;
  hash: TransactionId;
  status: SentTransfer["status"];
  /** In milliseconds. */
  at: number;
  from: Address;
  to: Address;
  amount: bigint;
  token: SentTransfer["token"];
  /** Set when it was an NFT. The token is then its contract, and the amount is how many of them moved. */
  nft?: MovedNft;
};

export type HistoryPage = {
  transfers: Transfer[];
  /**
   * The networks are read separately, and one can be further back in time than
   * another. Before this moment some transfers may still be missing.
   */
  completeSince: number;
  /** What to ask for next. Null when there is nothing older. */
  next: string | null;
  /** Networks that could not be read. */
  unavailable: NetworkId[];
};

export type HistoryPageJson = Omit<HistoryPage, "transfers"> & {
  transfers: (Omit<Transfer, "amount"> & { amount: string })[];
};

export const historyToJson = (page: HistoryPage): HistoryPageJson => ({
  ...page,
  transfers: page.transfers.map((transfer) => ({ ...transfer, amount: transfer.amount.toString() })),
});

export const historyFromJson = (json: HistoryPageJson): HistoryPage => ({
  ...json,
  transfers: json.transfers.map((transfer) => ({ ...transfer, amount: BigInt(transfer.amount) })),
});

/**
 * Puts the pages together, newest first, with what this browser sent on top of
 * it. The networks only list transfers that went through, so the ones that are
 * on their way, failed or were cancelled come from here.
 */
export function combineHistory(
  pages: readonly HistoryPage[],
  sent: readonly SentTransfer[],
  mine: readonly Address[],
  tokens: readonly Token[] = [],
): Transfer[] {
  const completeSince = pages.at(-1)?.completeSince ?? 0;
  const all = new Map<string, Transfer>();
  for (const page of pages) {
    for (const transfer of page.transfers) {
      if (transfer.at >= completeSince) all.set(transfer.id, transfer);
    }
  }
  const recorded = new Set([...all.values()].map(({ hash }) => hash));
  for (const { id, hash, status, sentAt, from, to, amount, token, nft } of sent) {
    if (!isIn(mine, from) || recorded.has(hash) || sentAt < completeSince) continue;
    all.set(id, { id, hash, status, at: sentAt, from, to, amount: BigInt(amount), token, ...(nft && { nft }) });
  }
  // The wallet's own token list may have a logo that the history does not have.
  const logos = new Map(tokens.map((token) => [`${token.chainId}:${token.address}`, token.logo]));
  return [...all.values()]
    .map((transfer) => {
      const { token } = transfer;
      const logo = token.logo ?? logos.get(`${token.chainId}:${token.address}`) ?? null;
      return logo === token.logo ? transfer : { ...transfer, token: { ...token, logo } };
    })
    .sort((a, b) => b.at - a.at);
}

export type Direction = "sent" | "received" | "to-yourself";

/** Somebody can have two addresses, of which every network only knows one. */
const isIn = (mine: readonly Address[], address: Address) => mine.some((own) => sameAddress(own, address));

export function directionOf({ from, to }: Pick<Transfer, "from" | "to">, mine: readonly Address[]): Direction {
  if (sameAddress(from, to)) return "to-yourself";
  return isIn(mine, from) ? "sent" : "received";
}

/** The other side of the transfer. */
export const otherSide = ({ from, to }: Pick<Transfer, "from" | "to">, mine: readonly Address[]): Address =>
  isIn(mine, from) ? to : from;

/**
 * Everybody this wallet really sent something to. A token contract can claim any
 * transfer it likes, also one from you, so only tokens count that somebody we
 * trust has listed.
 */
export const peopleSentTo = (transfers: readonly Transfer[], mine: readonly Address[], isListed: (token: Transfer["token"]) => boolean): Address[] =>
  transfers
    .filter((transfer) => transfer.status === "confirmed" && directionOf(transfer, mine) === "sent" && isListed(transfer.token))
    .map(({ to }) => to);

/**
 * A transfer that was put in the history so that somebody copies the address
 * from it. It comes from, or claims to go to, an address that only looks like
 * one you know.
 */
export const isBait = (transfer: Transfer, mine: readonly Address[], known: readonly KnownAddress[]) =>
  findLookAlike(otherSide(transfer, mine), known) !== undefined;
