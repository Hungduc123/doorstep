import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/history/route";
import type { HistoryPageJson } from "@/wallet/history";
import { type Ask, startFakeAlchemy } from "../support/fake-alchemy";
import { cookieOf, requestFrom, SECRET } from "../support/session";

const ME = "0x82c42AAf30665C64470129f8c6b2e90E52E4a603";
const MAI = "0x9f91DA9b434813122606F5E8961296a80622dA61";
const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const LOGO = "https://static.alchemyapi.io/images/assets/3408.png";

type Call = { id: number; method: string; params: [Record<string, unknown> & string] };
let fake: Awaited<ReturnType<typeof startFakeAlchemy>>;
let answer: (network: string, call: Call) => unknown;
/** What Alchemy knows about NFTs. */
let described: unknown[];

beforeEach(async () => {
  described = [];
  fake = await startFakeAlchemy(({ kind, network, body }: Ask) => {
    if (kind === "nfts") return { body: { nfts: described } };
    const calls = body as Call[];
    const results = calls.map((call) => ({ id: call.id, result: answer(network!, call) }));
    return results.some(({ result }) => result === "refuse") ? { status: 403, body: {} } : { body: results.toReversed() };
  });
  for (const [name, value] of Object.entries({ ...fake.env, SESSION_SECRET: SECRET })) vi.stubEnv(name, value);
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await fake.stop();
});

const get = async (after?: string, nft?: string) => {
  const query = new URLSearchParams({ address: ME, ...(after === undefined ? {} : { after }), ...(nft === undefined ? {} : { nft }) });
  const response = await GET(requestFrom(`/api/history?${query}`, await cookieOf(ME)));
  return { status: response.status, body: (await response.json()) as HistoryPageJson & { problem?: string } };
};

const entry = (change: Record<string, unknown> = {}) => ({
  uniqueId: `0x${"1".repeat(64)}:log:1`,
  hash: `0x${"1".repeat(64)}`,
  from: ME.toLowerCase(),
  to: MAI.toLowerCase(),
  asset: "USDC",
  category: "erc20",
  rawContract: { value: "0x47868c0", address: USDC.toLowerCase(), decimal: "0x6" },
  metadata: { blockTimestamp: "2026-12-20T08:00:00.000Z" },
  ...change,
});
const metadata = { symbol: "USDC", name: "USD Coin", decimals: 6, logo: LOGO };
const onlyBase = (sent: unknown[], more: object = {}) => (network: string, { method, params }: Call) => {
  if (method === "alchemy_getTokenMetadata") return metadata;
  return network === "base-mainnet" && params[0].fromAddress ? { transfers: sent, ...more } : { transfers: [] };
};

it("reads both directions on every network, without transfers of nothing", async () => {
  answer = onlyBase([entry()]);
  const { body } = await get();
  expect(body).toEqual({
    completeSince: 0,
    next: null,
    unavailable: [],
    transfers: [
      {
        id: `8453:0x${"1".repeat(64)}:log:1`,
        hash: `0x${"1".repeat(64)}`,
        status: "confirmed",
        at: Date.parse("2026-12-20T08:00:00.000Z"),
        from: ME,
        to: MAI,
        amount: "75000000",
        token: { chainId: 8453, address: USDC, symbol: "USDC", decimals: 6, logo: LOGO },
      },
    ],
  });
  const lists = fake.asked.filter(({ body }) => body[0].method === "alchemy_getAssetTransfers");
  expect(lists).toHaveLength(6);
  for (const { body } of lists) {
    expect(body.map((call: Call) => Object.keys(call.params[0]).find((key) => /Address$/.test(key)))).toEqual(["fromAddress", "toAddress"]);
    expect(body.every((call: Call) => call.params[0].excludeZeroValue === true)).toBe(true);
  }
});

it("goes on where every list stopped, and says up to when it is complete", async () => {
  answer = onlyBase([entry()], { pageKey: "page-2" });
  const first = await get();
  expect(first.body.completeSince).toBe(Date.parse("2026-12-20T08:00:00.000Z"));

  fake.asked.length = 0;
  answer = onlyBase([entry({ uniqueId: "older" })]);
  const second = await get(first.body.next!);
  expect(second.body).toMatchObject({ completeSince: 0, next: null });
  expect(fake.asked).toHaveLength(1);
  expect(fake.asked[0].body).toMatchObject([{ params: [{ fromAddress: ME, pageKey: "page-2" }] }]);
});

it.each(["nonsense", "{}", '{"5:from":""}', '{"1:from":7}', '["1:from"]'])("refuses %s as a place to go on", async (after) => {
  answer = onlyBase([]);
  expect((await get(after)).status).toBe(400);
  expect(fake.asked).toEqual([]);
});

it("leaves out what is broken, and shows coins that a contract sent", async () => {
  const good = entry({ uniqueId: "coins", category: "internal", asset: "ETH", rawContract: { value: "0x1", address: null, decimal: "0x12" } });
  answer = onlyBase([
    good,
    entry({ to: null }),
    entry({ hash: "0x1" }),
    entry({ metadata: {} }),
    entry({ rawContract: { value: "0x0", address: USDC, decimal: "0x6" } }),
    entry({ rawContract: { value: "0x1", address: null, decimal: null } }),
  ]);
  const { body } = await get();
  expect(body.transfers).toMatchObject([{ id: "8453:coins", amount: "1", token: { address: null, symbol: "ETH", decimals: 18 } }]);
});

it("shows the other networks when one is switched off", async () => {
  const base = onlyBase([entry()]);
  answer = (network, call) => (network === "opt-mainnet" ? "refuse" : base(network, call));
  const { body } = await get();
  expect(body.transfers).toHaveLength(1);
  expect(body.unavailable).toEqual([10]);

  answer = () => "refuse";
  expect(await get()).toEqual({ status: 502, body: { problem: "refused" } });
});

describe("NFTs", () => {
  const LANTERNS = "0x793D72c6A720F2539e26460642dD7AC93dF2670C";
  const COFFEES = "0x5da933F23156BfFA31708C1e7a20dc9599815eB6";
  const lantern = (tokenId: string, change: Record<string, unknown> = {}) =>
    entry({
      uniqueId: `lantern-${tokenId}`,
      category: "erc721",
      asset: null,
      tokenId,
      erc1155Metadata: [],
      rawContract: { value: null, address: LANTERNS.toLowerCase(), decimal: null },
      ...change,
    });
  const coffees = entry({
    uniqueId: "coffees",
    category: "erc1155",
    asset: null,
    tokenId: null,
    erc1155Metadata: [
      { tokenId: "0x01", value: "0x03" },
      { tokenId: "0x02", value: "0x00" },
      { tokenId: "0x05", value: "0x01" },
    ],
    rawContract: { value: null, address: COFFEES.toLowerCase(), decimal: null },
  });

  it("shows them by name, next to the tokens", async () => {
    answer = onlyBase([lantern("0x0f"), entry()]);
    described = [
      {
        contract: { address: LANTERNS, name: "Lanterns", isSpam: false },
        tokenId: "15",
        tokenType: "ERC721",
        name: "Mid-Autumn Star",
        image: { thumbnailUrl: "https://nft2-cdn.alchemy.com/1" },
      },
    ];
    const { body } = await get();
    expect(body.transfers).toHaveLength(2);
    expect(body.transfers[0]).toMatchObject({
      amount: "1",
      token: { chainId: 8453, address: LANTERNS, symbol: "Lanterns", decimals: 0 },
      nft: { tokenId: "15", standard: "ERC-721", name: "Mid-Autumn Star", collection: "Lanterns", isSpam: false },
    });
    const asked = fake.asked.filter(({ kind }) => kind === "nfts");
    expect(asked).toMatchObject([{ network: "base-mainnet", method: "getNFTMetadataBatch", body: { tokens: [{ contractAddress: LANTERNS, tokenId: "15" }] } }]);
  });

  it("splits a transfer that moves several at once, and still shows them without names", async () => {
    answer = onlyBase([coffees]);
    const { body } = await get();
    expect(body.transfers.map(({ id, amount, nft }) => [id, amount, nft!.tokenId, nft!.standard, nft!.name])).toEqual([
      ["8453:coffees", "3", "1", "ERC-1155", "NFT #1"],
      ["8453:coffees:1", "1", "5", "ERC-1155", "NFT #5"],
    ]);
  });

  it("tells the story of a single one", async () => {
    const bought = lantern("0x0f", { uniqueId: "bought", from: MAI, to: ME, metadata: { blockTimestamp: "2026-11-01T08:00:00.000Z" } });
    answer = (network, { params }) => ({
      transfers: network !== "base-mainnet" ? [] : params[0].fromAddress ? [lantern("0x0f"), lantern("0x10")] : [bought],
    });
    const { body } = await get(undefined, `8453:${LANTERNS}:15`);
    expect(body.transfers.map(({ id }) => id)).toEqual(["8453:lantern-0x0f", "8453:bought"]);
    const calls = fake.asked.filter(({ kind }) => kind === "rpc");
    expect(calls).toHaveLength(1);
    expect(calls[0].body[0].params[0]).toMatchObject({ contractAddresses: [LANTERNS], category: ["erc721", "erc1155"] });
  });

  it("only takes a real NFT", async () => {
    expect((await get(undefined, "8453:0x1:1")).status).toBe(400);
    expect(fake.asked).toEqual([]);
  });
});
