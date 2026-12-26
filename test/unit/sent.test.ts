import { decodeFunctionData, erc1155Abi, erc20Abi, erc721Abi } from "viem";
import { afterEach, describe, expect, it, vi } from "vitest";
import { addSent, changeSent, readAddresses, readSent, requestOf, saveAddress, type SentTransfer } from "@/wallet/sent";
import { createSavedStore } from "@/wallet/store";

const sent: SentTransfer = {
  id: `0x${"11".repeat(32)}`,
  hash: `0x${"11".repeat(32)}`,
  status: "pending",
  sentAt: 1,
  from: "0x82c42AAf30665C64470129f8c6b2e90E52E4a603",
  to: "0x9f91DA9b434813122606F5E8961296a80622dA61",
  amount: "250000000",
  token: { chainId: 8453, address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", symbol: "USDC", decimals: 6, logo: null },
};

it("rebuilds the signed transaction from what was saved", () => {
  const { to, value, data } = requestOf(JSON.parse(JSON.stringify(sent)));
  expect(to).toBe(sent.token.address);
  expect(value).toBe(0n);
  expect(decodeFunctionData({ abi: erc20Abi, data: data! })).toEqual({
    functionName: "transfer",
    args: [sent.to, 250_000_000n],
  });
  expect(requestOf({ ...sent, token: { ...sent.token, address: null } })).toMatchObject({ to: sent.to, value: 250_000_000n });
});

describe("a saved NFT", () => {
  const picture = {
    small: "https://res.cloudinary.com/alchemyapi/image/upload/thumbnailv2/1",
    large: "https://res.cloudinary.com/alchemyapi/image/upload/convert-png/1",
  };
  const nft = { tokenId: "15", standard: "ERC-721", name: "Star", collection: "Lanterns", picture, isSpam: false } as const;
  const lantern: SentTransfer = { ...sent, amount: "1", token: { ...sent.token, symbol: "Lanterns", decimals: 0 }, nft };

  it("becomes the same transaction again, in the variant that asks contracts first", () => {
    const read = (saved: SentTransfer) => requestOf(readSent(JSON.parse(JSON.stringify([saved])))[0]);
    expect(read(lantern)).toMatchObject({ to: sent.token.address, value: 0n });
    expect(decodeFunctionData({ abi: erc721Abi, data: read(lantern).data! })).toEqual({
      functionName: "safeTransferFrom",
      args: [sent.from, sent.to, 15n],
    });
    const many: SentTransfer = { ...lantern, amount: "2", nft: { ...nft, standard: "ERC-1155" } };
    expect(decodeFunctionData({ abi: erc1155Abi, data: read(many).data! })).toEqual({
      functionName: "safeTransferFrom",
      args: [sent.from, sent.to, 15n, 2n, "0x"],
    });
  });

  it("is used only when it is complete, and with a picture that we can trust", () => {
    expect(readSent([lantern])).toEqual([lantern]);
    for (const broken of [{ tokenId: "0x1" }, { tokenId: 15 }, { standard: "ERC-20" }, { name: null }, { isSpam: "no" }]) {
      expect(readSent([{ ...lantern, nft: { ...nft, ...broken } }]), JSON.stringify(broken)).toEqual([]);
    }
    expect(readSent([{ ...lantern, token: { ...lantern.token, address: null } }])).toEqual([]);
    const elsewhere = { ...nft, picture: { ...picture, small: "https://somebody.example/1.png" } };
    expect(readSent([{ ...lantern, nft: elsewhere }])[0].nft!.picture).toBeNull();
  });
});

it("keeps the newest transfers and changes only the right one", () => {
  const other = { ...sent, id: `0x${"22".repeat(32)}` as const };
  const list = changeSent(sent.id, { status: "confirmed" })(addSent(other)([sent]));
  expect(list.map(({ id, status }) => [id, status])).toEqual([
    [other.id, "pending"],
    [sent.id, "confirmed"],
  ]);
  const many = Array.from({ length: 50 }, () => sent);
  expect(addSent(other)(many)).toHaveLength(50);
});

it("replaces the name of an address that is saved twice", () => {
  const list = [{ name: "Mai", address: sent.to }].map((entry) => entry);
  expect(saveAddress({ name: "Mai Tran", address: sent.to })(list)).toEqual([{ name: "Mai Tran", address: sent.to }]);
});

describe("what comes out of storage", () => {
  it("is used only when it is complete", () => {
    expect(readSent([sent, null, 7, { ...sent, amount: "1.5" }, { ...sent, token: { ...sent.token, chainId: 5 } }, { ...sent, hash: "0x1" }])).toEqual([sent]);
    expect(readSent({ not: "a list" })).toEqual([]);
    expect(readAddresses([{ name: "Mai", address: sent.to.toLowerCase() }, { name: "Mai" }, { name: 1, address: sent.to }])).toEqual([
      { name: "Mai", address: sent.to },
    ]);
  });

  afterEach(() => vi.unstubAllGlobals());

  it("cannot break the app", () => {
    vi.stubGlobal("window", { addEventListener() {}, removeEventListener() {} });
    vi.stubGlobal("localStorage", { getItem: () => "{ damaged", setItem: () => { throw new Error("full"); } });
    const store = createSavedStore("key", ["start"], (json) => json as string[]);
    expect(store.get()).toEqual(["start"]);
    store.set((list) => [...list, "next"]);
    expect(store.get()).toEqual(["start", "next"]);
  });
});
