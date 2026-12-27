import type { StaticImageData } from "next/image";
import type { Address } from "@/wallet/address";
import { coinOf, families, type NetworkId } from "@/wallet/networks";
import { EXAMPLE_COLLECTIONS } from "@/wallet/example-nfts";
import { type Nft, nftKey, type NftRef, ONLY_ONE } from "@/wallet/nft";
import { type Token, tokenKey } from "@/wallet/token";
import arbitrum from "./networks/arbitrum.svg";
import base from "./networks/base.svg";
import ethereum from "./networks/ethereum.svg";
import optimism from "./networks/optimism.svg";
import polygon from "./networks/polygon.svg";
import robinhood from "./networks/robinhood.svg";
import solana from "./networks/solana.svg";
import catCalico from "./nfts/cat-calico.svg";
import catGinger from "./nfts/cat-ginger.svg";
import catInk from "./nfts/cat-ink.svg";
import coffee from "./nfts/coffee.svg";
import kitePhoenix from "./nfts/kite-phoenix.svg";
import lanternDiamond from "./nfts/lantern-diamond.svg";
import lanternGarlic from "./nfts/lantern-garlic.svg";
import lanternRound from "./nfts/lantern-round.svg";
import lanternStar from "./nfts/lantern-star.svg";
import lanternTall from "./nfts/lantern-tall.svg";
import arb from "./tokens/arb.png";
import eth from "./tokens/eth.png";
import eurc from "./tokens/eurc.png";
import link from "./tokens/link.png";
import pol from "./tokens/pol.png";
import sol from "./tokens/sol.png";
import usdc from "./tokens/usdc.png";

const familyIcons: Record<(typeof families)[number]["main"]["id"], StaticImageData> = {
  1: ethereum,
  8453: base,
  42161: arbitrum,
  10: optimism,
  137: polygon,
  4663: robinhood,
  solana,
};

/** A test network has the icon of the main network that it belongs to. */
export const networkIcons = Object.fromEntries(
  families.flatMap(({ main, test }) => [main, test].map(({ id }) => [id, familyIcons[main.id]])),
) as Record<NetworkId, StaticImageData>;

const coinLogos: Record<string, StaticImageData> = { ETH: eth, POL: pol, SOL: sol };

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
      [421614, "0x75faf114eafb1BDbe2F0316DF893fd58CE46AA4d", usdc],
      [11155420, "0x5fd84259d66Cd46123540766Be93DFE6D43130D7", usdc],
      [80002, "0x41E94Eb019C0762f9Bfcf9Fb1E58725BfB0e7582", usdc],
      [421614, "0xb1D4538B4571d411F07960EF2838Ce337FE1E80E", link],
      [11155420, "0xE4aB69C077896252FAFBD49EFD26B5D171A32410", link],
      [80002, "0x0Fd9e8d3aF1aaee056EB9e802c3A762a667b1904", link],
      [46630, "0xD610B8f58689de7755947C05342A2DFaC30ebD57", link],
      ["solana", "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", usdc],
      ["solana-devnet", "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU", usdc],
      ["solana-devnet", "HzwqbKZw8HxMN6bF2yFZNrht3c2iXXzpKcFu7uBEDKtr", eurc],
    ] as const
  ).map(([chainId, address, logo]) => [tokenKey({ chainId, address: address as Address }), logo]),
);

/** The logo of a token, or null if there is none that belongs to this exact contract. */
export function logoOf(token: Pick<Token, "chainId" | "address" | "logo">): StaticImageData | string | null {
  if (token.address === null) return coinLogos[coinOf(token.chainId).symbol];
  return logosByContract.get(tokenKey(token)) ?? token.logo;
}

const { lanterns, cats, coffees, kites } = EXAMPLE_COLLECTIONS;

/** The pictures of the example. They come with the app, because the example cannot reach any network. */
const picturesByNft = new Map<string, StaticImageData>(
  (
    [
      [lanterns, "3", lanternRound],
      [lanterns, "8", lanternGarlic],
      [lanterns, "15", lanternStar],
      [lanterns, "21", lanternDiamond],
      [lanterns, "34", lanternTall],
      [cats, "7", catGinger],
      [cats, "12", catInk],
      [cats, "40", catCalico],
      [coffees, "1", coffee],
      [kites, ONLY_ONE, kitePhoenix],
    ] as const
  ).map(([collection, tokenId, picture]) => [nftKey({ chainId: collection.chainId, contract: collection.contract as Address, tokenId }), picture]),
);

/** Pictures of an NFT, the best one first. The next one is for when that does not load. */
export function picturesOf(nft: NftRef & Pick<Nft, "picture">, size: "small" | "large"): (StaticImageData | string)[] {
  const own = picturesByNft.get(nftKey(nft));
  if (own) return [own];
  if (!nft.picture) return [];
  const { small, large } = nft.picture;
  return [...new Set(size === "large" ? [large, small] : [small, large])];
}
