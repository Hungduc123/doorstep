import "server-only";
import { SYSTEM_PROGRAM_ADDRESS } from "@solana-program/system";
import { address as addressOf, getAddressEncoder, getProgramDerivedAddress, isSignature } from "@solana/kit";
import { type SolanaAddress, toSolanaAddress } from "@/wallet/address";
import type { Transfer } from "@/wallet/history";
import { coinOf, type SolanaId } from "@/wallet/networks";
import { TOKEN_PROGRAMS } from "@/wallet/solana/facts";
import { cleanLabel, type Token, type TokenList } from "@/wallet/token";
import { askSolana } from "./alchemy";

/** Solana sends every transaction whole, so this is smaller than for the other networks. */
const PAGE_SIZE = 20;
/**
 * A single transaction that is newer than this makes Solana refuse the whole page.
 * It names the parts of a transfer the same way in all of them, so any version is fine.
 */
const ANY_VERSION = 255;
/** Advertisers send less than a cent with a link in it to everybody. In lamports, a billion to one SOL. */
const TOO_LITTLE_TO_MEAN_ANYTHING = 10_000n;

type Amount = { amount?: string; decimals?: number };
type Parsed = { type?: string; info?: Record<string, unknown> & { tokenAmount?: Amount } };
type Instruction = { program?: string; parsed?: Parsed | string };
type TokenBalance = { accountIndex: number; mint: string; owner?: string; uiTokenAmount?: Amount };
export type SolanaTransaction = {
  blockTime: number | null;
  transaction: { signatures: string[]; message: { accountKeys: (string | { pubkey: string })[]; instructions: Instruction[] } };
  meta: {
    innerInstructions?: { index: number; instructions: Instruction[] }[] | null;
    preTokenBalances?: TokenBalance[] | null;
    postTokenBalances?: TokenBalance[] | null;
  } | null;
};

/** The next page of everything that this account took part in, with the other places where it keeps tokens. */
export async function readSolanaHistory(id: SolanaId, owner: SolanaAddress, after: string) {
  const { data, paginationToken } = await askSolana<{ data: SolanaTransaction[]; paginationToken?: string | null }>(
    id,
    "getTransactionsForAddress",
    [
      owner,
      {
        limit: PAGE_SIZE,
        transactionDetails: "full",
        encoding: "jsonParsed",
        maxSupportedTransactionVersion: ANY_VERSION,
        sortOrder: "desc",
        filters: { status: "succeeded", tokenAccounts: "balanceChanged" },
        ...(after ? { paginationToken: after } : {}),
      },
    ],
  );
  const moved = data.flatMap((transaction) => movesIn(transaction, owner));
  const about = await describeMints(id, moved.flatMap(({ mint }) => mint ?? []));
  const coin = coinOf(id);
  return {
    transfers: moved.map(({ mint, decimals, ...move }): Transfer => {
      const symbol = mint ? about(mint)?.symbol || "Unnamed" : coin.symbol;
      return { ...move, id: `${id}:${move.id}`, status: "confirmed", token: { chainId: id, address: mint, symbol, decimals, logo: null } };
    }),
    next: paginationToken ?? null,
    completeSince: paginationToken ? (data.at(-1)?.blockTime ?? 0) * 1000 : 0,
  };
}

type Move = Pick<Transfer, "id" | "at" | "from" | "to" | "amount"> & { hash: Transfer["hash"]; mint: SolanaAddress | null; decimals: number };

/**
 * What came to somebody in one transaction, and what left. Tokens move between
 * accounts that belong to people, so every account is replaced by its owner.
 * Whatever stays with one owner, such as wrapping SOL, did not move for us.
 */
export function movesIn({ blockTime, transaction, meta }: SolanaTransaction, owner: SolanaAddress): Move[] {
  const hash = transaction.signatures[0];
  if (!blockTime || !meta || !isSignature(hash)) return [];
  const keys = transaction.message.accountKeys.map((key) => (typeof key === "string" ? key : key.pubkey));
  const places = new Map(
    [...(meta.preTokenBalances ?? []), ...(meta.postTokenBalances ?? [])].map((balance) => [keys[balance.accountIndex], balance]),
  );
  const ownerOf = (place: unknown) => toSolanaAddress(places.get(place as string)?.owner ?? place);

  const all = new Map<string, Move>();
  const add = (from: SolanaAddress | null, to: SolanaAddress | null, amount: bigint, mint: SolanaAddress | null, decimals: number) => {
    if (!from || !to || amount <= 0n || (from === owner) === (to === owner)) return;
    // A trade can take many small steps between the same two.
    const key = [from, to, mint].join();
    const known = all.get(key);
    if (known) known.amount += amount;
    else all.set(key, { id: `${hash}:${all.size}`, hash, at: blockTime * 1000, from, to, amount, mint, decimals });
  };

  const steps = transaction.message.instructions.flatMap((instruction, index) => [
    instruction,
    ...(meta.innerInstructions?.filter((inner) => inner.index === index).flatMap((inner) => inner.instructions) ?? []),
  ]);
  for (const { program, parsed } of steps) {
    if (typeof parsed !== "object" || !parsed.info) continue;
    const { type = "", info } = parsed;
    if (program === "system" && (type === "transfer" || type === "transferWithSeed")) {
      add(ownerOf(info.source), ownerOf(info.destination), readAmount(info.lamports), null, 9);
    }
    if (program !== "spl-token" && program !== "spl-token-2022") continue;
    const place = places.get((type.startsWith("mint") || type.startsWith("burn") ? info.account : info.source) as string) ?? places.get(info.destination as string);
    const mint = toSolanaAddress(info.mint ?? place?.mint);
    const decimals = info.tokenAmount?.decimals ?? place?.uiTokenAmount?.decimals;
    if (!mint || typeof decimals !== "number") continue;
    const amount = readAmount(info.tokenAmount?.amount ?? info.amount);
    const authority = places.has(info.source as string) ? ownerOf(info.source) : toSolanaAddress(info.authority ?? info.multisigAuthority);
    // New tokens come from nobody, and burned ones go there.
    if (/^transfer(Checked(WithFee)?)?$/.test(type)) add(authority, ownerOf(info.destination), amount, mint, decimals);
    else if (/^mintTo(Checked)?$/.test(type)) add(SYSTEM_PROGRAM_ADDRESS, ownerOf(info.account), amount, mint, decimals);
    else if (/^burn(Checked)?$/.test(type)) add(ownerOf(info.account), SYSTEM_PROGRAM_ADDRESS, amount, mint, decimals);
  }
  return [...all.values()].filter(({ mint, to, amount }) => mint || to !== owner || amount >= TOO_LITTLE_TO_MEAN_ANYTHING);
}

function readAmount(value: unknown): bigint {
  return typeof value === "string" || typeof value === "number" ? BigInt(/^\d+$/.test(String(value)) ? value : 0) : 0n;
}

type Mint = { name: string; symbol: string };

/** What a token says about itself hardly ever changes, so it is asked once. */
const remembered = new Map<string, Mint>();
const MAX_REMEMBERED = 5_000;
/** Each needs two accounts, and one question may have a hundred. */
const MAX_ASKED = 50;

const METAPLEX = addressOf("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s");
const encoder = getAddressEncoder();

/** Newer tokens carry their name themselves. For the others it is in an account of Metaplex, which is found by their address. */
export async function describeMints(id: SolanaId, mints: readonly SolanaAddress[]): Promise<(mint: SolanaAddress) => Mint | undefined> {
  const keyOf = (mint: SolanaAddress) => `${id}:${mint}`;
  const unknown = [...new Set(mints)].filter((mint) => !remembered.has(keyOf(mint))).slice(0, MAX_ASKED);
  if (unknown.length > 0) {
    const pages = await Promise.all(
      unknown.map((mint) =>
        getProgramDerivedAddress({ programAddress: METAPLEX, seeds: ["metadata", encoder.encode(METAPLEX), encoder.encode(mint)] }),
      ),
    );
    // Without this the list still has amounts, only no names.
    const accounts = await askSolana<{ value: ({ data: unknown } | null)[] }>(id, "getMultipleAccounts", [
      unknown.flatMap((mint, index) => [mint, pages[index][0]]),
      { encoding: "jsonParsed" },
    ]).catch(() => null);
    if (remembered.size > MAX_REMEMBERED) remembered.clear();
    unknown.forEach((mint, index) => {
      if (accounts) remembered.set(keyOf(mint), readMint(accounts.value[index * 2]?.data, accounts.value[index * 2 + 1]?.data));
    });
  }
  return (mint) => remembered.get(keyOf(mint));
}

export function readMint(mint: unknown, page: unknown): Mint {
  const extensions = (mint as { parsed?: { info?: { extensions?: { extension?: string; state?: Partial<Mint> }[] } } } | undefined)?.parsed?.info?.extensions;
  const own = Array.isArray(extensions) ? extensions.find(({ extension }) => extension === "tokenMetadata")?.state : undefined;
  const { name, symbol } = own ?? readMetaplex(page) ?? {};
  const clean = (text: unknown, length: number) => cleanLabel(String(text ?? ""), length);
  // Metaplex fills short texts up with zeros, so an empty one only shows after cleaning.
  return { name: clean(name, 40), symbol: clean(symbol, 12) || clean(name, 12) };
}

/** One byte for the kind, two addresses, and then texts that start with their length. */
const FIRST_TEXT = 1 + 32 + 32;

function readMetaplex(page: unknown): Mint | null {
  if (!Array.isArray(page) || typeof page[0] !== "string") return null;
  const bytes = Buffer.from(page[0], "base64");
  let at = FIRST_TEXT;
  const readText = () => {
    if (at + 4 > bytes.length) return "";
    const length = bytes.readUInt32LE(at);
    const text = bytes.subarray(at + 4, at + 4 + Math.min(length, 100)).toString("utf8");
    at += 4 + length;
    return text;
  };
  return { name: readText(), symbol: readText() };
}

type HeldAccount = { account: { data: { parsed?: { info?: { mint?: string; tokenAmount?: Amount } } } } };

/** Alchemy has no list of tokens for this network, so the network itself is asked. */
export async function readDevnetTokens(owner: SolanaAddress): Promise<TokenList> {
  const id = "solana-devnet";
  const [coins, ...held] = await Promise.all([
    askSolana<{ value: number }>(id, "getBalance", [owner]),
    ...TOKEN_PROGRAMS.map((programId) =>
      askSolana<{ value: HeldAccount[] }>(id, "getTokenAccountsByOwner", [owner, { programId }, { encoding: "jsonParsed" }]),
    ),
  ]);

  // Somebody can keep one token in several places.
  const found = new Map<SolanaAddress, { balance: bigint; decimals: number }>();
  for (const { account } of held.flatMap(({ value }) => value)) {
    const { mint: text, tokenAmount } = account.data.parsed?.info ?? {};
    const [mint, balance] = [toSolanaAddress(text), readAmount(tokenAmount?.amount)];
    if (!mint || balance === 0n || typeof tokenAmount?.decimals !== "number") continue;
    found.set(mint, { balance: balance + (found.get(mint)?.balance ?? 0n), decimals: tokenAmount.decimals });
  }
  const about = await describeMints(id, [...found.keys()]);
  const coin: Token = { chainId: id, address: null, ...coinOf(id), balance: BigInt(coins.value), price: null, logo: null };
  return {
    tokens: [
      ...(coin.balance > 0n ? [coin] : []),
      ...[...found].map(([mint, { balance, decimals }]): Token => {
        const { name, symbol } = about(mint) ?? {};
        return { chainId: id, address: mint, symbol: symbol || "Unnamed", name: name || "Unnamed token", decimals, balance, price: null, logo: null };
      }),
    ],
    unavailable: [],
  };
}
