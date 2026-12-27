import "server-only";
import { type SolanaAddress, toSolanaAddress } from "@/wallet/address";
import { coinOf, type SolanaId } from "@/wallet/networks";
import { TOKEN_PROGRAMS } from "@/wallet/solana/accounts";
import type { Token, TokenList } from "@/wallet/token";
import { askSolana } from "./alchemy";
import { describeMints } from "./solana-mints";
import { type Amount, readAmount } from "./solana-moves";

type HeldAccount = { account: { data: { parsed?: { info?: { mint?: string; tokenAmount?: Amount } } } } };

/** Every token of an account, as the network itself knows them. */
export async function readHeld(id: SolanaId, owner: SolanaAddress): Promise<Map<SolanaAddress, { balance: bigint; decimals: number }>> {
  const held = await Promise.all(
    TOKEN_PROGRAMS.map((programId) =>
      askSolana<{ value: HeldAccount[] }>(id, "getTokenAccountsByOwner", [owner, { programId }, { encoding: "jsonParsed" }]),
    ),
  );
  // Somebody can keep one token in several places.
  const found = new Map<SolanaAddress, { balance: bigint; decimals: number }>();
  for (const { account } of held.flatMap(({ value }) => value)) {
    const { mint: text, tokenAmount } = account.data.parsed?.info ?? {};
    const [mint, balance] = [toSolanaAddress(text), readAmount(tokenAmount?.amount)];
    if (!mint || balance === 0n || typeof tokenAmount?.decimals !== "number") continue;
    found.set(mint, { balance: balance + (found.get(mint)?.balance ?? 0n), decimals: tokenAmount.decimals });
  }
  return found;
}

/** Alchemy has no list of tokens for this network, so the network itself is asked. */
export async function readDevnetTokens(owner: SolanaAddress): Promise<TokenList> {
  const id = "solana-devnet";
  const [coins, held] = await Promise.all([askSolana<{ value: number }>(id, "getBalance", [owner]), readHeld(id, owner)]);
  const about = await describeMints(id, [...held.keys()]);
  const coin: Token = { chainId: id, address: null, ...coinOf(id), balance: BigInt(coins.value), price: null, logo: null };
  return {
    tokens: [
      ...(coin.balance > 0n ? [coin] : []),
      ...[...held].flatMap(([mint, { balance, decimals }]): Token[] => {
        const { name, symbol, nft } = about(mint) ?? {};
        if (nft) return [];
        return [{ chainId: id, address: mint, symbol: symbol || "Unnamed", name: name || "Unnamed token", decimals, balance, price: null, logo: null }];
      }),
    ],
    unavailable: [],
  };
}

/** For Solana an NFT is a token that there is only one of. Those have a room of their own. */
export async function withoutNfts(id: SolanaId, tokens: readonly Token[]): Promise<Token[]> {
  const isSingle = ({ balance, decimals }: Token) => balance === 1n && decimals === 0;
  const about = await describeMints(id, tokens.flatMap((token) => (isSingle(token) ? (toSolanaAddress(token.address) ?? []) : [])));
  return tokens.filter((token) => !isSingle(token) || !about(token.address as SolanaAddress)?.nft);
}
