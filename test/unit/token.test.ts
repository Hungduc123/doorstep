import { type Address, parseUnits } from "viem";
import { describe, expect, it } from "vitest";
import { arrangeTokens, cleanLabel, fromJson, isSmall, toJson, type Token } from "@/wallet/token";

const token = (change: Partial<Token>): Token => ({
  chainId: 1,
  address: "0x514910771AF9Ca656af840dff83E8264EcF986CA" as Address,
  symbol: "LINK",
  name: "Chainlink",
  decimals: 18,
  balance: parseUnits("1", 18),
  price: 10, logo: null,
  ...change,
});

describe("cleanLabel", () => {
  it("removes characters that hide or turn text around", () => {
    expect(cleanLabel("US\u200bDC\u202e", 12)).toBe("USDC");
    expect(cleanLabel("  Two\n\nlines ", 40)).toBe("Two lines");
  });

  it("cuts long names without breaking a character in two", () => {
    expect(cleanLabel("🧱🧱🧱🧱", 3)).toBe("🧱🧱…");
  });
});

it("puts the most valuable token first and keeps spam and test tokens out of the total", () => {
  const cheap = token({ symbol: "CHEAP", price: 2 });
  const dear = token({ symbol: "DEAR", price: 500 });
  const spam = token({ symbol: "FREE", price: null, balance: parseUnits("1000000", 18) });
  const test = token({ symbol: "ETH", chainId: 11155111, address: null, price: 3000 });
  const { priced, unpriced, test: onTestNetworks, total } = arrangeTokens([cheap, test, spam, dear]);

  expect(priced).toEqual([dear, cheap]);
  expect(unpriced).toEqual([spam]);
  expect(onTestNetworks).toEqual([test]);
  expect(total).toBe(502);
});

it("calls a token small below one cent, but not when nobody knows what it is worth", () => {
  const worth = (balance: string, change: Partial<Token> = {}) => isSmall(token({ price: 1, balance: parseUnits(balance, 18), ...change }));
  expect(worth("0.0099")).toBe(true);
  expect(worth("0.01")).toBe(false);
  expect(worth("0.0099", { price: null })).toBe(false);
  expect(worth("0.0099", { chainId: 11155111 })).toBe(false);
});

it("survives the trip from server to browser", () => {
  const list = { tokens: [token({ balance: 2n ** 200n })], unavailable: [8453 as const] };
  expect(fromJson(JSON.parse(JSON.stringify(toJson(list))))).toEqual(list);
});
