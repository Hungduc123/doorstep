import type { StaticImageData } from "next/image";
import { coinOf, type NetworkId } from "@/wallet/networks";
import { type Token, tokenKey } from "@/wallet/token";
import arbitrum from "./networks/arbitrum.svg";
import base from "./networks/base.svg";
import ethereum from "./networks/ethereum.svg";
import optimism from "./networks/optimism.svg";
import polygon from "./networks/polygon.svg";
import arb from "./tokens/arb.png";
import eth from "./tokens/eth.png";
import eurc from "./tokens/eurc.png";
import link from "./tokens/link.png";
import pol from "./tokens/pol.png";
import usdc from "./tokens/usdc.png";

export const networkIcons: Record<NetworkId, StaticImageData> = {
  1: ethereum,
  8453: base,
  42161: arbitrum,
  10: optimism,
  137: polygon,
  11155111: ethereum,
  84532: base,
};

/**
 * Logos that come with the app: for the example, and for the test tokens that
 * the faucets of Circle and Chainlink hand out, which no list has a logo for.
 * Every contract address is from the website of whoever issues the token.
 */
const logosByContract = new Map<string, StaticImageData>(
  (
    [
      [8453, "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", usdc],
      [1, "0x514910771AF9Ca656af840dff83E8264EcF986CA", link],
      [42161, "0x912CE59144191C1204E64559FE8253a0e49E6548", arb],
      [11155111, "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238", usdc],
      [84532, "0x036CbD53842c5426634e7929541eC2318f3dCF7e", usdc],
      [11155111, "0x08210F9170F89Ab7658F0B5E3fF39b0E03C594D4", eurc],
      [84532, "0x808456652fdb597867f38412077A9182bf77359F", eurc],
      [11155111, "0x779877A7B0D9E8603169DdbD7836e478b4624789", link],
      [84532, "0xE4aB69C077896252FAFBD49EFD26B5D171A32410", link],
    ] as const
  ).map(([chainId, address, logo]) => [tokenKey({ chainId, address }), logo]),
);

/** The logo of a token, or null if there is none that belongs to this exact contract. */
export function logoOf(token: Pick<Token, "chainId" | "address" | "logo">): StaticImageData | string | null {
  if (token.address === null) return coinOf(token.chainId).symbol === "POL" ? pol : eth;
  return logosByContract.get(tokenKey(token)) ?? token.logo;
}
