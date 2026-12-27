import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/nfts/route";
import { readNft, readNumber } from "@/server/nfts";
import type { NftPage } from "@/wallet/nft";
import { type Ask, startFakeAlchemy, TEST_KEY } from "../support/fake-alchemy";
import { cookieOf, requestFrom, SECRET } from "../support/session";

const ME = "0x82c42AAf30665C64470129f8c6b2e90E52E4a603";
const LANTERNS = "0x793D72c6A720F2539e26460642dD7AC93dF2670C";
const SMALL = "https://res.cloudinary.com/alchemyapi/image/upload/thumbnailv2/base-mainnet/1";
const LARGE = "https://res.cloudinary.com/alchemyapi/image/upload/convert-png/base-mainnet/1";

/** An entry as Alchemy sends it. */
const entry = (change: Record<string, unknown> = {}) => ({
  contract: { address: LANTERNS.toLowerCase(), name: "LNTRN", isSpam: false, openSeaMetadata: { collectionName: "Lanterns of Hội An" } },
  tokenId: "3",
  tokenType: "ERC721",
  name: "Round Lantern",
  description: "One of 40.",
  balance: "1",
  image: { thumbnailUrl: SMALL, pngUrl: LARGE, originalUrl: "https://somebody.example/1.png" },
  raw: { metadata: { attributes: [{ trait_type: "Silk", value: "Vermilion" }] } },
  ...change,
});

type Fake = Awaited<ReturnType<typeof startFakeAlchemy>>;
let fake: Fake;
let answer: (ask: Ask) => { status?: number; body: unknown };

beforeEach(async () => {
  fake = await startFakeAlchemy((ask) => answer(ask));
  for (const [name, value] of Object.entries({ ...fake.env, SESSION_SECRET: SECRET })) vi.stubEnv(name, value);
});
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await fake.stop();
});

const get = async (after?: string, cookie?: string) => {
  const query = new URLSearchParams({ address: ME, ...(after === undefined ? {} : { after }) });
  const response = await GET(requestFrom(`/api/nfts?${query}`, cookie ?? (await cookieOf(ME))));
  return { status: response.status, body: (await response.json()) as NftPage & { problem?: string } };
};
const on = (slug: string, page: object) => (ask: Ask) => ({ body: ask.network === slug ? page : { ownedNfts: [] } });

describe("GET /api/nfts", () => {
  it("reads the NFTs on every network", async () => {
    answer = on("base-mainnet", { ownedNfts: [entry()], pageKey: null });
    expect(await get()).toEqual({
      status: 200,
      body: {
        next: null,
        unavailable: [], partial: [],
        nfts: [
          {
            chainId: 8453,
            contract: LANTERNS,
            tokenId: "3",
            name: "Round Lantern",
            collection: "Lanterns of Hội An",
            standard: "ERC-721",
            balance: "1",
            description: "One of 40.",
            traits: [{ name: "Silk", value: "Vermilion" }],
            picture: { small: SMALL, large: LARGE },
            isSpam: false,
          },
        ],
      },
    });
    expect(fake.asked).toHaveLength(6);
    expect(fake.asked.every(({ method, body }) => method === "getNFTsForOwner" && body.owner === ME)).toBe(true);
  });

  it("goes on where every network stopped, and leaves the others alone", async () => {
    answer = on("eth-mainnet", { ownedNfts: [entry()], pageKey: "page-2" });
    const { body } = await get();
    fake.asked.length = 0;
    answer = on("eth-mainnet", { ownedNfts: [entry({ tokenId: "4" })] });
    expect((await get(body.next!)).body).toMatchObject({ next: null, nfts: [{ tokenId: "4" }] });
    expect(fake.asked).toMatchObject([{ network: "eth-mainnet", body: { pageKey: "page-2" } }]);
  });

  it.each(["nonsense", "{}", '{"5":""}', '{"1":7}'])("refuses %s as a place to go on", async (after) => {
    expect((await get(after)).status).toBe(400);
    expect(fake.asked).toEqual([]);
  });

  it("only answers the owner", async () => {
    expect((await get(undefined, "")).status).toBe(401);
    expect((await get(undefined, await cookieOf(LANTERNS))).status).toBe(403);
    expect(fake.asked).toEqual([]);
  });

  it("shows the other networks when one is switched off", async () => {
    const base = on("base-mainnet", { ownedNfts: [entry()] });
    answer = (ask) => (ask.network === "opt-mainnet" ? { status: 403, body: {} } : base(ask));
    expect((await get()).body).toMatchObject({ unavailable: [10], nfts: [{ tokenId: "3" }] });
  });

  it("waits for its turn when Alchemy is busy", async () => {
    vi.spyOn(Math, "random").mockReturnValue(0);
    let refusals = 2;
    answer = (ask) => (ask.network === "base-mainnet" && refusals-- > 0 ? { status: 429, body: {} } : on("base-mainnet", { ownedNfts: [entry()] })(ask));
    const started = Date.now();
    expect((await get()).body).toMatchObject({ unavailable: [], nfts: [{ tokenId: "3" }] });
    expect(fake.asked).toHaveLength(8);
    expect(Date.now() - started).toBeGreaterThan(2_000);
  });

  it("says why nothing came, without the key", async () => {
    answer = () => ({ status: 403, body: { error: `No access for ${TEST_KEY}` } });
    expect(await get()).toEqual({ status: 502, body: { problem: "refused" } });
    vi.stubEnv("ALCHEMY_API_KEY", "a-wrong-key");
    expect(await get()).toEqual({ status: 502, body: { problem: "bad-key" } });
  });
});

describe("one entry", () => {
  it("is left out when a part that counts is broken", () => {
    for (const change of [
      { contract: undefined },
      { contract: { address: "0x1" } },
      { tokenId: "three" },
      { tokenId: undefined },
      { tokenType: "NO_SUPPORTED_NFT_STANDARD" },
      { balance: "0" },
      { balance: "-1" },
    ]) {
      expect(readNft(8453, entry(change)), JSON.stringify(change)).toBeNull();
    }
  });

  it("does with whatever is there", () => {
    const bare = { contract: { address: LANTERNS }, tokenId: "0x0b", tokenType: "ERC1155", balance: "12" };
    expect(readNft(8453, bare)).toMatchObject({
      tokenId: "11",
      name: "Unnamed collection #11",
      standard: "ERC-1155",
      balance: "12",
      description: null,
      traits: [],
      picture: null,
      isSpam: false,
    });
  });

  it("never shows a picture from the site of whoever made it", () => {
    const pictures = (image: object) => readNft(8453, entry({ image }))!.picture;
    expect(pictures({ thumbnailUrl: "https://somebody.example/1.png", pngUrl: LARGE })).toEqual({ small: LARGE, large: LARGE });
    expect(pictures({ thumbnailUrl: SMALL, pngUrl: null })).toEqual({ small: SMALL, large: SMALL });
    expect(pictures({ thumbnailUrl: null, cachedUrl: "data:image/svg+xml,<svg/>", originalUrl: "ipfs://1" })).toBeNull();
  });

  it("cleans the words, which a stranger wrote", () => {
    const nft = readNft(8453, entry({ name: "\u202eevil\u0000  name\n", description: "a".repeat(5_000) }))!;
    expect(nft.name).toBe("evil name");
    expect(nft.description!.length).toBeLessThanOrEqual(280);
  });

  it("reads traits in every form that they come in", () => {
    const read = (attributes: unknown) => readNft(8453, entry({ raw: { metadata: { attributes } } }))!.traits;
    expect(
      read([
        { trait_type: "Level", value: 0 },
        { trait_type: "Lit", value: false },
        { trait_type: "Born", display_type: "date", value: 1_700_000_000 },
        { trait_type: "Broken date", display_type: "date", value: 1e300 },
        { trait_type: "List", value: ["a"] },
        { value: "No name" },
        null,
      ]),
    ).toEqual([
      { name: "Level", value: "0" },
      { name: "Lit", value: "false" },
      { name: "Born", value: "2023-11-14" },
      { name: "Broken date", value: "1e+300" },
    ]);
    expect(read({ Silk: "Red" })).toEqual([]);
    expect(readNft(8453, entry({ raw: { metadata: "<html>" } }))!.traits).toEqual([]);
  });

  it("is spam only when Alchemy says so", () => {
    const isSpam = (value: unknown) => readNft(8453, entry({ contract: { address: LANTERNS, isSpam: value } }))!.isSpam;
    expect([true, "true", false, "false", null, undefined].map(isSpam)).toEqual([true, true, false, false, false, false]);
  });
});

it("reads whole numbers however they are written", () => {
  const largest = (2n ** 256n - 1n).toString();
  expect(readNumber("0x0b")).toBe("11");
  expect(readNumber(largest)).toBe(largest);
  expect(readNumber(`0x${"f".repeat(64)}`)).toBe(largest);
  for (const text of ["", "0x", "1.5", "-1", "1e3", 7, null, undefined, "9".repeat(79)]) expect(readNumber(text)).toBeNull();
});
