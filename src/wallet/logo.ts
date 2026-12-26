import type { Address } from "./address";
import type { NetworkId } from "./networks";

const ALCHEMY = "https://static.alchemyapi.io/images/";
const TRUST_WALLET = "https://raw.githubusercontent.com/trustwallet/assets/master/blockchains/";

/** The only places a token's logo may come from. next.config.ts lets the server fetch from these and no others. */
export const LOGO_SOURCES = [ALCHEMY, TRUST_WALLET];

const TRUST_WALLET_FOLDERS: Partial<Record<NetworkId, string>> = {
  1: "ethereum",
  8453: "base",
  42161: "arbitrum",
  10: "optimism",
  137: "polygon",
  solana: "solana",
};

/** Repeats the address if it is one we accept, and drops everything else. */
export function readLogo(address: unknown): string | null {
  const url = typeof address === "string" ? URL.parse(address) : null;
  return url && !url.search && LOGO_SOURCES.some((source) => url.href.startsWith(source)) ? url.href : null;
}

/**
 * Where Trust Wallet's public list keeps the logo of this contract, if it has
 * one. The list goes by address. Going by name would hand the logo of USDC to
 * everybody who calls a token "USDC".
 */
export function trustWalletLogo(chainId: NetworkId, contract: Address): string | null {
  const folder = TRUST_WALLET_FOLDERS[chainId];
  return folder ? `${TRUST_WALLET}${folder}/assets/${contract}/logo.png` : null;
}
