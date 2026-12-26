import type { Address } from "viem";
import { describe, expect, it } from "vitest";
import { arrangeNfts, collectionsOf, type Nft, nftKey, type NftPage, readNftKey, shortId } from "@/wallet/nft";
import { readPicture } from "@/wallet/picture";

const LANTERNS: Address = "0x793D72c6A720F2539e26460642dD7AC93dF2670C";
const CATS: Address = "0x850030908efD343fc8c805Bd9fe38dBf53F5D60D";
const picture = { small: "https://nft2-cdn.alchemy.com/1", large: "https://nft2-cdn.alchemy.com/1" };

const nft = (tokenId: string, change: Partial<Nft> = {}): Nft => ({
  chainId: 8453,
  contract: LANTERNS,
  tokenId,
  name: `Lantern ${tokenId}`,
  collection: "Lanterns",
  standard: "ERC-721",
  balance: "1",
  description: null,
  traits: [],
  picture,
  isSpam: false,
  ...change,
});
const page = (...nfts: Nft[]): NftPage => ({ nfts, next: null, unavailable: [] });
const ids = (list: Nft[]) => list.map(({ tokenId }) => tokenId);

describe("the wall", () => {
  it("keeps test networks and spam apart from the rest", () => {
    const { real, test, spam } = arrangeNfts([page(nft("1"), nft("2", { chainId: 84532 }), nft("3", { isSpam: true, chainId: 84532 }))]);
    expect([real, test, spam].map(ids)).toEqual([["1"], ["2"], ["3"]]);
  });

  it("shows pictures first, but never moves what is already there", () => {
    const first = page(nft("1", { picture: null }), nft("2"));
    expect(ids(arrangeNfts([first]).real)).toEqual(["2", "1"]);
    expect(ids(arrangeNfts([first, page(nft("3"), nft("2"))]).real)).toEqual(["2", "1", "3"]);
  });

  it("groups by contract, because anybody can use the same name", () => {
    const list = collectionsOf([nft("1"), nft("2"), nft("1", { contract: CATS }), nft("1", { chainId: 1 })]);
    expect(list.map(({ key, count }) => [key, count]).sort()).toEqual(
      [
        [`8453:${LANTERNS.toLowerCase()}`, 2],
        [`8453:${CATS.toLowerCase()}`, 1],
        [`1:${LANTERNS.toLowerCase()}`, 1],
      ].sort(),
    );
  });
});

it("reads back the key of an NFT, and nothing else", () => {
  const largest = nft((2n ** 256n - 1n).toString());
  expect(readNftKey(nftKey(largest))).toEqual({ chainId: 8453, contract: LANTERNS, tokenId: largest.tokenId });
  for (const text of ["", "8453", `5:${LANTERNS}:1`, `8453:${LANTERNS}:0x1`, `8453:0x12:1`, `8453:${LANTERNS}:1:2`]) {
    expect(readNftKey(text), text).toBeNull();
  }
});

it("shortens only numbers that nobody reads", () => {
  expect(shortId("88112")).toBe("88112");
  expect(shortId("12345678901234567890")).toBe("1234…7890");
});

it("takes pictures only from where Alchemy keeps its copies", () => {
  const good = "https://res.cloudinary.com/alchemyapi/image/upload/thumbnailv2/eth-mainnet/1";
  expect(readPicture(good)).toBe(good);
  for (const address of [
    "https://res.cloudinary.com/somebody/image/upload/1",
    "https://res.cloudinary.com/alchemyapi/../somebody/1.png",
    "http://nft2-cdn.alchemy.com/1",
    "https://nft2-cdn.alchemy.com.somebody.example/1",
    "https://nft2-cdn.alchemy.com@somebody.example/1",
    "https://nft2-cdn.alchemy.com/1?to=https://somebody.example",
    "data:image/svg+xml,<svg/>",
    "ipfs://1",
    "",
    null,
    7,
  ]) {
    expect(readPicture(address), String(address)).toBeNull();
  }
});
