import type { Address, Hash } from "viem";
import { expect, it } from "vitest";
import type { SolanaAddress } from "@/wallet/address";
import { combineHistory, directionOf, historyFromJson, historyToJson, type HistoryPage, isBait, otherSide, peopleSentTo, type Transfer } from "@/wallet/history";
import type { SentTransfer } from "@/wallet/sent";

const ME: Address = "0x82c42AAf30665C64470129f8c6b2e90E52E4a603";
const MAI: Address = "0x9f91DA9b434813122606F5E8961296a80622dA61";
const NOT_MAI: Address = "0x9f91C721a4400Ac4C0096d506E352580da33dA61";
const usdc: Transfer["token"] = { chainId: 8453, address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", symbol: "USDC", decimals: 6, logo: null };

const hash = (number: number): Hash => `0x${String(number).padStart(64, "0")}`;
const transfer = (number: number, change: Partial<Transfer> = {}): Transfer => ({
  id: `8453:${number}`,
  hash: hash(number),
  status: "confirmed",
  at: number * 1000,
  from: ME,
  to: MAI,
  amount: 1n,
  token: usdc,
  ...change,
});
const page = (transfers: Transfer[], change: Partial<HistoryPage> = {}): HistoryPage => ({ transfers, completeSince: 0, next: null, unavailable: [], ...change });
const sent = (number: number, status: SentTransfer["status"]): SentTransfer => ({
  id: hash(number), hash: hash(number), status, sentAt: number * 1000, from: ME, to: MAI, amount: "1", token: usdc,
});

it("puts everything in order, once, with what is still on its way", () => {
  const list = combineHistory([page([transfer(1), transfer(4)]), page([transfer(2), transfer(1)])], [sent(4, "confirmed"), sent(5, "pending"), sent(3, "failed")], [ME]);
  expect(list.map(({ at, status }) => [at, status])).toEqual([
    [5000, "pending"],
    [4000, "confirmed"],
    [3000, "failed"],
    [2000, "confirmed"],
    [1000, "confirmed"],
  ]);
});

it("does not show a stretch of time in which some networks are still missing", () => {
  const first = page([transfer(9), transfer(1)], { completeSince: 5000, next: "more" });
  expect(combineHistory([first], [sent(2, "failed")], [ME]).map(({ at }) => at)).toEqual([9000]);
  expect(combineHistory([first, page([transfer(3)])], [], [ME]).map(({ at }) => at)).toEqual([9000, 3000, 1000]);
});

it("only shows what this account sent", () => {
  expect(combineHistory([], [{ ...sent(1, "pending"), from: MAI }], [ME])).toEqual([]);
});

it("remembers which NFT was sent, until the network lists it", () => {
  const nft = { tokenId: "3", standard: "ERC-721", name: "Round Lantern", collection: "Lanterns", picture: null, isSpam: false } as const;
  expect(combineHistory([], [{ ...sent(1, "pending"), nft }], [ME])[0].nft).toEqual(nft);
  expect(combineHistory([], [sent(1, "pending")], [ME])[0]).not.toHaveProperty("nft");
});

it("borrows a logo from the token list", () => {
  const held = { ...usdc, name: "USD Coin", balance: 1n, price: 1, logo: "https://static.alchemyapi.io/images/1.png" };
  expect(combineHistory([page([transfer(1)])], [], [ME], [held])[0].token.logo).toBe(held.logo);
});

it("knows which way a transfer went", () => {
  expect(directionOf({ from: ME, to: MAI }, [ME])).toBe("sent");
  expect(directionOf({ from: MAI, to: ME }, [ME])).toBe("received");
  expect(directionOf({ from: ME, to: ME }, [ME])).toBe("to-yourself");

  const [mine, theirs] = ["EfnWYCroPXr49sT9FZ795EVb2bPNWWU3vfTrPPeejjPw", "DNRbnb47E95rS3MxioThHTzBFyaAgpYwyFBG7YzhmSGU"] as SolanaAddress[];
  expect(directionOf({ from: mine, to: theirs }, [ME, mine])).toBe("sent");
  expect(directionOf({ from: theirs, to: mine }, [ME, mine])).toBe("received");
  expect(otherSide({ from: theirs, to: mine }, [ME, mine])).toBe(theirs);
});

it("finds bait in both directions, and is not fooled by a token that only claims to be sent", () => {
  const known = [{ name: "Mai", address: MAI }];
  expect(isBait(transfer(1, { from: NOT_MAI, to: ME }), [ME], known)).toBe(true);
  expect(isBait(transfer(1, { to: NOT_MAI }), [ME], known)).toBe(true);
  expect(isBait(transfer(1), [ME], known)).toBe(false);

  const fake = { ...usdc, address: "0x2a7e1337592Eb2baA68b182062416A5d8343a9BE" as Address };
  const list = [transfer(1), transfer(2, { to: NOT_MAI, token: fake }), transfer(3, { from: NOT_MAI, to: ME })];
  expect(peopleSentTo(list, [ME], (token) => token.address === usdc.address)).toEqual([MAI]);
});

it("survives the trip from server to browser", () => {
  const whole = page([transfer(1, { amount: 2n ** 200n })], { next: "more" });
  expect(historyFromJson(JSON.parse(JSON.stringify(historyToJson(whole))))).toEqual(whole);
});
