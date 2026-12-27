import "server-only";
import type { SolanaAddress } from "@/wallet/address";
import type { HistoryPage, Transfer } from "@/wallet/history";
import { coinOf, type SolanaId } from "@/wallet/networks";
import { movedNft, ONLY_ONE } from "@/wallet/nft";
import { askSolana } from "./alchemy";
import { describeAssets, type Described } from "./solana-assets";
import { type Move, movesIn, type SolanaTransaction } from "./solana-moves";

/** Solana sends every transaction whole, so this is smaller than for the other networks. */
const PAGE_SIZE = 20;
/** The most that Alchemy sends whole in one answer. */
const MAX_FROM_ONE_PLACE = 100;
const MAX_FROM_A_TREE = 20;
/**
 * A single transaction that is newer than this makes Solana refuse the whole page.
 * It names the parts of a transfer the same way in all of them, so any version is fine.
 */
const ANY_VERSION = 255;

type Page = { data: SolanaTransaction[]; paginationToken?: string | null };

const readPage = (id: SolanaId, address: string, limit: number, more: Record<string, unknown>, filters: Record<string, unknown> = {}) =>
  askSolana<Page>(id, "getTransactionsForAddress", [
    address,
    {
      limit,
      transactionDetails: "full",
      encoding: "jsonParsed",
      maxSupportedTransactionVersion: ANY_VERSION,
      sortOrder: "desc",
      filters: { status: "succeeded", ...filters },
      ...more,
    },
  ]);

/** The next page of everything that this account took part in, with the other places where it keeps tokens. */
export async function readSolanaHistory(id: SolanaId, owner: SolanaAddress, after: string) {
  const { data, paginationToken } = await readPage(id, owner, PAGE_SIZE, after ? { paginationToken: after } : {}, {
    tokenAccounts: "balanceChanged",
  });
  return {
    transfers: await readMoves(id, owner, data),
    next: paginationToken ?? null,
    completeSince: paginationToken ? (data.at(-1)?.blockTime ?? 0) * 1000 : 0,
  };
}

/** How one NFT came to this account. There can be more than we ask for, but nobody has so many of one. */
export async function readSolanaNftHistory(id: SolanaId, nft: SolanaAddress, owner: SolanaAddress): Promise<HistoryPage> {
  // A plain transfer of a token only names the places that it moves between, and never the token.
  const { value: places } = await askSolana<{ value: { pubkey: string }[] }>(id, "getTokenAccountsByOwner", [
    owner,
    { mint: nft },
    { encoding: "base64", dataSlice: { offset: 0, length: 0 } },
  ]).catch(() => ({ value: [] }));
  const pages = await Promise.all([nft, ...places.map(({ pubkey }) => pubkey)].map((address) => readPage(id, address, MAX_FROM_ONE_PLACE, {})));
  const found = pages.flatMap(({ data }) => data);
  const all = found.length > 0 ? found : await readFromTree(id, nft);
  const once = new Map(all.map((transaction) => [transaction.transaction.signatures[0], transaction]));
  const transfers = await readMoves(id, owner, [...once.values()], nft);
  return { transfers: transfers.sort((a, b) => b.at - a.at), completeSince: 0, next: null, unavailable: [] };
}

/** No transaction ever names a compressed NFT, only its place in a tree. Alchemy remembers which ones changed it. */
async function readFromTree(id: SolanaId, nft: SolanaAddress): Promise<SolanaTransaction[]> {
  const { items = [] } = await askSolana<{ items?: [signature: string, step: string][] }>(id, "getAssetSignatures", {
    id: nft,
    limit: MAX_FROM_A_TREE,
    page: 1,
  }).catch(() => ({ items: [] }));
  const signatures = [...new Set(items.map(([signature]) => signature))];
  const found = await Promise.all(
    signatures.map((signature) =>
      askSolana<SolanaTransaction | null>(id, "getTransaction", [signature, { encoding: "jsonParsed", maxSupportedTransactionVersion: ANY_VERSION }]),
    ),
  );
  return found.filter((transaction) => transaction !== null);
}

/** The transfers in these transactions, with names. `only` leaves out everything but one NFT. */
async function readMoves(id: SolanaId, owner: SolanaAddress, transactions: SolanaTransaction[], only?: SolanaAddress): Promise<Transfer[]> {
  const moved = (await Promise.all(transactions.map((transaction) => movesIn(transaction, owner))))
    .flat()
    .filter(({ mint }) => !only || mint === only);
  const about = await describeAssets(id, moved.flatMap(({ mint, piece }) => (mint ? [{ address: mint, ...piece }] : [])));
  return moved.map((move) => toTransfer(id, move, move.mint ? about(move.mint) : undefined));
}

function toTransfer(chainId: SolanaId, { id, hash, at, from, to, amount, mint, decimals }: Move, about?: Described): Transfer {
  const nft = mint && about?.nft ? { chainId, contract: mint, tokenId: ONLY_ONE, balance: "1", ...about.nft } : null;
  const symbol = nft ? nft.collection : mint ? about?.symbol || "Unnamed" : coinOf(chainId).symbol;
  return {
    id: `${chainId}:${id}`,
    hash,
    status: "confirmed",
    at,
    from,
    to,
    amount,
    token: { chainId, address: mint, symbol, decimals, logo: null },
    ...(nft && { nft: movedNft(nft) }),
  };
}
