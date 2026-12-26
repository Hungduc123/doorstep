import { formatUnits } from "viem";
import { type Address, addressKey } from "./address";
import { isTestNetwork, type NetworkId } from "./networks";

export type Token = {
  chainId: NetworkId;
  /** Null for the network's own coin, such as ETH. */
  address: Address | null;
  symbol: string;
  name: string;
  decimals: number;
  balance: bigint;
  /** US dollars for one whole token. Null when nobody quotes a price. */
  price: number | null;
  /** An address from logo.ts. Null when nobody we trust has a logo for this contract. */
  logo: string | null;
};

export type TokenList = {
  tokens: Token[];
  /** Networks that could not be read. Their tokens are missing from the list. */
  unavailable: NetworkId[];
};

/** JSON has no bigint, so balances travel as text. */
export type TokenListJson = Omit<TokenList, "tokens"> & {
  tokens: (Omit<Token, "balance"> & { balance: string })[];
};

export const toJson = (list: TokenList): TokenListJson => ({
  ...list,
  tokens: list.tokens.map((token) => ({ ...token, balance: token.balance.toString() })),
});

export const fromJson = (json: TokenListJson): TokenList => ({
  ...json,
  tokens: json.tokens.map((token) => ({ ...token, balance: BigInt(token.balance) })),
});

export const tokenKey = (token: Pick<Token, "chainId" | "address">) =>
  `${token.chainId}:${token.address ? addressKey(token.address) : "coin"}`;

export function valueOf(token: Token): number | null {
  return token.price === null ? null : Number(formatUnits(token.balance, token.decimals)) * token.price;
}

/** Below this many US dollars a token is left out of the list, unless the person wants to see it. */
export const SMALL_VALUE = 0.01;

export function isSmall(token: Token): boolean {
  const value = valueOf(token);
  return value !== null && value < SMALL_VALUE && !isTestNetwork(token.chainId);
}

export type ArrangedTokens = {
  priced: Token[];
  /** On real networks a token without a price is most often spam. */
  unpriced: Token[];
  test: Token[];
  total: number;
};

export function arrangeTokens(tokens: readonly Token[]): ArrangedTokens {
  const real = tokens.filter((token) => !isTestNetwork(token.chainId));
  const byValue = (a: Token, b: Token) => valueOf(b)! - valueOf(a)!;
  const byName = (a: Token, b: Token) =>
    Number(a.address !== null) - Number(b.address !== null) || a.symbol.localeCompare(b.symbol);

  const priced = real.filter((token) => token.price !== null).sort(byValue);
  return {
    priced,
    unpriced: real.filter((token) => token.price === null).sort(byName),
    test: tokens.filter((token) => isTestNetwork(token.chainId)).sort(byName),
    total: priced.reduce((sum, token) => sum + valueOf(token)!, 0),
  };
}

/**
 * Token names are written by strangers. Invisible and direction-changing
 * characters can make one name look like another, so they are removed.
 */
export function cleanLabel(text: string, maxLength: number): string {
  const visible = Array.from(text.replace(/\s+/g, " ").replace(/\p{C}/gu, "").trim());
  return visible.length > maxLength ? `${visible.slice(0, maxLength - 1).join("")}…` : visible.join("");
}
