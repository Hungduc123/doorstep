import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/tokens/route";
import { readToken } from "@/server/alchemy";
import { type Ask, startFakeAlchemy, TEST_KEY } from "../support/fake-alchemy";

const ADDRESS = "0x82c42AAf30665C64470129f8c6b2e90E52E4a603";
const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";

const usdc = {
  network: "base-mainnet",
  tokenAddress: USDC.toLowerCase(),
  tokenBalance: "0x000000000000000000000000000000000000000000000000000000004a817c80",
  tokenMetadata: { decimals: 6, name: "USD Coin", symbol: "USDC", logo: null },
  tokenPrices: [{ currency: "usd", value: "0.9998", lastUpdatedAt: "2026-12-26T00:00:00Z" }],
  error: null,
};
const eth = {
  network: "eth-mainnet",
  tokenAddress: null,
  tokenBalance: "842100000000000000",
  tokenMetadata: { decimals: null, name: null, symbol: null, logo: null },
  tokenPrices: [{ currency: "usd", value: "3330.5", lastUpdatedAt: "2026-12-26T00:00:00Z" }],
};

type Fake = Awaited<ReturnType<typeof startFakeAlchemy>>;
let fake: Fake;
let answer: (ask: Ask) => { status?: number; body: unknown };

beforeEach(async () => {
  fake = await startFakeAlchemy((ask) => answer(ask));
  for (const [name, value] of Object.entries(fake.env)) vi.stubEnv(name, value);
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await fake.stop();
});

const get = (address: string, headers: Record<string, string> = {}) =>
  GET(new NextRequest(`http://localhost/api/tokens?address=${address}`, { headers }));
/** Only the first group of networks has something. */
const onlyMain = (tokens: unknown[]) => (ask: Ask) => ({
  body: { data: { tokens: ask.body.addresses[0].networks.includes("eth-mainnet") ? tokens : [] } },
});

describe("GET /api/tokens", () => {
  it("turns Alchemy's answer into tokens", async () => {
    answer = onlyMain([usdc, eth]);
    const response = await get(ADDRESS);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      unavailable: [],
      tokens: [
        { chainId: 8453, address: USDC, symbol: "USDC", name: "USD Coin", decimals: 6, balance: "1250000000", price: 0.9998 },
        { chainId: 1, address: null, symbol: "ETH", name: "Ether", decimals: 18, balance: "842100000000000000", price: 3330.5 },
      ],
    });
  });

  it("asks about at most five networks at a time, and about each of them once", async () => {
    answer = onlyMain([]);
    await get(ADDRESS);
    const groups = fake.asked.map(({ body }) => body.addresses[0].networks as string[]);
    expect(Math.max(...groups.map((group) => group.length))).toBeLessThanOrEqual(5);
    expect(groups.flat().sort()).toEqual(
      ["arb-mainnet", "base-mainnet", "base-sepolia", "eth-mainnet", "eth-sepolia", "matic-mainnet", "opt-mainnet"].sort(),
    );
  });

  it("follows the pages, but not forever", async () => {
    answer = ({ body }) => {
      if (!body.addresses[0].networks.includes("eth-mainnet")) return { body: { data: { tokens: [] } } };
      return { body: { data: { tokens: body.pageKey ? [eth] : [usdc], pageKey: "more" } } };
    };
    const { tokens } = await (await get(ADDRESS)).json();
    expect(tokens).toHaveLength(2);
    expect(fake.asked.filter(({ body }) => body.pageKey).length).toBe(4);
  });

  it("says which networks are missing instead of leaving them out silently", async () => {
    answer = ({ body }) => {
      if (!body.addresses[0].networks.includes("eth-mainnet")) return { status: 500, body: {} };
      return { body: { data: { tokens: [eth] }, error: { message: "partial", partialErrors: [{ network: "base-mainnet", message: "down" }] } } };
    };
    const { tokens, unavailable } = await (await get(ADDRESS)).json();
    expect(tokens).toHaveLength(1);
    expect(unavailable).toEqual([8453, 11155111, 84532]);
  });

  it("leaves out only the network that is switched off in the Alchemy app", async () => {
    answer = ({ body }) =>
      body.addresses[0].networks.includes("matic-mainnet")
        ? { status: 403, body: { error: { message: "MATIC_MAINNET is not enabled for this app" } } }
        : { body: { data: { tokens: body.addresses[0].networks.includes("eth-mainnet") ? [eth] : [] } } };
    const { tokens, unavailable } = await (await get(ADDRESS)).json();
    expect(tokens).toHaveLength(1);
    expect(unavailable).toEqual([137]);
  });

  it.each([
    [401, 502, "bad-key"],
    [403, 502, "refused"],
    [429, 503, "busy"],
    [500, 502, "unreachable"],
  ])("reports status %i from Alchemy as %i, %s", async (from, status, problem) => {
    answer = () => ({ status: from, body: { error: { message: `https://api.g.alchemy.com/data/v1/${TEST_KEY}` } } });
    const response = await get(ADDRESS);
    const text = await response.text();
    expect([response.status, JSON.parse(text)]).toEqual([status, { problem }]);
    expect(text).not.toContain(TEST_KEY);
  });

  it("says so when the key is missing", async () => {
    vi.stubEnv("ALCHEMY_API_KEY", "");
    const response = await get(ADDRESS);
    expect([response.status, await response.json()]).toEqual([503, { problem: "missing-key" }]);
    expect(fake.asked).toEqual([]);
  });

  it("does not repeat the key when Alchemy cannot be reached", async () => {
    vi.stubEnv("ALCHEMY_DATA_URL", "http://127.0.0.1:1/data/v1");
    const text = await (await get(ADDRESS)).text();
    expect(JSON.parse(text)).toEqual({ problem: "unreachable" });
  });

  it("only answers this site, and only about addresses", async () => {
    answer = onlyMain([]);
    expect((await get("0x123")).status).toBe(400);
    expect((await get(ADDRESS, { "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect((await get(ADDRESS, { "sec-fetch-site": "same-site" })).status).toBe(403);
    expect(fake.asked).toEqual([]);
    expect((await get(ADDRESS, { "sec-fetch-site": "same-origin" })).status).toBe(200);
  });
});

describe("readToken", () => {
  it("drops what is empty, broken, or impossible to show correctly", () => {
    const broken = [
      { ...usdc, tokenBalance: "0x0" },
      { ...usdc, tokenBalance: "not a number" },
      { ...usdc, tokenBalance: null },
      { ...usdc, tokenMetadata: null },
      { ...usdc, tokenMetadata: { ...usdc.tokenMetadata, decimals: 300 } },
      { ...usdc, tokenAddress: "0x12" },
      { ...usdc, network: "solana-mainnet" },
      { ...usdc, error: "failed" },
    ];
    expect(broken.map(readToken)).toEqual(broken.map(() => null));
  });

  it("does not trust names or prices", () => {
    const strange = readToken({
      ...usdc,
      tokenMetadata: { decimals: 6, name: "\u202eUSD\u200b Coin", symbol: "USDC-visit-evil.example-to-claim" },
      tokenPrices: [{ currency: "usd", value: "NaN" }],
    });
    expect(strange).toMatchObject({ name: "USD Coin", symbol: "USDC-visit-…", price: null });
    expect(readToken({ ...usdc, tokenMetadata: { decimals: 6, name: "", symbol: "" } })).toMatchObject({
      name: "Unnamed token",
      symbol: "Unnamed",
    });
  });
});
