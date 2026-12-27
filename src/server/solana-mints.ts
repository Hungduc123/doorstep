import "server-only";
import { type SolanaAddress, toSolanaAddress } from "@/wallet/address";
import type { SolanaId } from "@/wallet/networks";
import type { Nft } from "@/wallet/nft";
import { bytesIn } from "@/wallet/solana/accounts";
import { findMetadata, isFungible, isProgrammable, type Metadata, readMetadata } from "@/wallet/solana/programs";
import { cleanLabel } from "@/wallet/token";
import { askSolana } from "./alchemy";

export type Mint = {
  name: string;
  symbol: string;
  /** Set when there is only one of it. */
  nft: { standard: Nft["standard"]; page: string; group: SolanaAddress | null } | null;
};

/** What a token says about itself hardly ever changes, so it is asked once. */
const remembered = new Map<string, Mint>();
const MAX_REMEMBERED = 5_000;
/** Each needs two accounts, and one question may have a hundred. */
const PER_QUESTION = 50;
const MAX_QUESTIONS = 10;

type AccountData = { data: unknown } | null;

/** Newer tokens carry their name themselves. For the others it is in an account of Metaplex, which is found by their address. */
export async function describeMints(id: SolanaId, mints: readonly SolanaAddress[]): Promise<(mint: SolanaAddress) => Mint | undefined> {
  const keyOf = (mint: SolanaAddress) => `${id}:${mint}`;
  const unknown = [...new Set(mints)].filter((mint) => !remembered.has(keyOf(mint)));
  if (unknown.length > 0 && remembered.size > MAX_REMEMBERED) remembered.clear();
  const parts = Array.from({ length: Math.min(MAX_QUESTIONS, Math.ceil(unknown.length / PER_QUESTION)) }, (_, index) =>
    unknown.slice(index * PER_QUESTION, (index + 1) * PER_QUESTION),
  );
  await Promise.all(
    parts.map(async (part) => {
      const pages = await Promise.all(part.map((mint) => findMetadata(mint)));
      // Without this the list still has amounts, only no names.
      const accounts = await askSolana<{ value: AccountData[] }>(id, "getMultipleAccounts", [
        part.flatMap((mint, index) => [mint, pages[index]]),
        { encoding: "jsonParsed" },
      ]).catch(() => null);
      part.forEach((mint, index) => {
        if (accounts) remembered.set(keyOf(mint), readMint(accounts.value[index * 2]?.data, accounts.value[index * 2 + 1]?.data));
      });
    }),
  );
  return (mint) => remembered.get(keyOf(mint));
}

type Extension = { extension?: string; state?: { name?: string; symbol?: string; uri?: string; group?: string } };
type MintInfo = { decimals?: number; supply?: string; extensions?: Extension[] };

export function readMint(mint: unknown, page: unknown): Mint {
  const info = (mint as { parsed?: { info?: MintInfo } } | undefined | null)?.parsed?.info;
  const stateOf = (name: string) =>
    Array.isArray(info?.extensions) ? info.extensions.find(({ extension }) => extension === name)?.state : undefined;
  const metadata = readMetadata(bytesIn({ data: page }));
  const own = stateOf("tokenMetadata");
  const { name, symbol } = own ?? metadata ?? {};
  const clean = (text: unknown, length: number) => cleanLabel(String(text ?? ""), length);
  return {
    name: clean(name, 60),
    symbol: clean(symbol, 12) || clean(name, 12),
    nft: isOnlyOne(info, metadata)
      ? {
          standard: metadata && isProgrammable(metadata) ? "Programmable NFT" : "NFT",
          page: own?.uri ?? metadata?.page ?? "",
          group: metadata?.collection ?? toSolanaAddress(stateOf("tokenGroupMember")?.group),
        }
      : null,
  };
}

/** After somebody burned an NFT there are none, but it still was one. */
function isOnlyOne(info: MintInfo | undefined, metadata: Metadata | null): boolean {
  if (!info || info.decimals !== 0 || (info.supply !== "1" && info.supply !== "0")) return false;
  return !metadata || !isFungible(metadata);
}
