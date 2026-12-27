import { getAddressEncoder, getBase58Decoder, getU64Encoder } from "@solana/kit";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as getHistory } from "@/app/api/history/route";
import { GET as getNfts } from "@/app/api/nfts/route";
import { GET as getTokens } from "@/app/api/tokens/route";
import { readMint } from "@/server/solana-mints";
import { movesIn, type SolanaTransaction } from "@/server/solana-moves";
import { looksLikeSpam } from "@/server/solana-spam";
import type { SolanaAddress } from "@/wallet/address";
import { BUBBLEGUM, CORE, findCompressed, findMetadata, TOKEN_METADATA } from "@/wallet/solana/programs";
import { type Ask, startFakeAlchemy } from "../support/fake-alchemy";
import { cookieOf, requestFrom, SECRET } from "../support/session";
import { coreAsset, coreCollection, metaplexPage, raw, text } from "../support/solana-nfts";

const ME = "EfnWYCroPXr49sT9FZ795EVb2bPNWWU3vfTrPPeejjPw" as SolanaAddress;
const LAN = "DNRbnb47E95rS3MxioThHTzBFyaAgpYwyFBG7YzhmSGU" as SolanaAddress;
const EVM = "0x82c42AAf30665C64470129f8c6b2e90E52E4a603";
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v" as SolanaAddress;
const NOBODY = "11111111111111111111111111111111";
/** The accounts where the two keep their USDC. */
const [MINE, HERS] = ["8q9UsPDnBXk3BeD2V8xMNgbNxqGVZZVSUEnkVPfHUDLi", "3h1zGmCwsRJnVk5BuRNMLsPaQu1y2aqXqXDWYCgrp5UG"];
const SIGNATURE = "5VERv8NMvzbJMEkV8xnrLkEaWRtSz9CosKDYjCJjBRnbJLgp8uirBgmQpjKhoR4tjF3ZpRzrFmBV6UjKdiSZkQUW";

type Instruction = SolanaTransaction["transaction"]["message"]["instructions"][number];
const step = (program: string, type: string, info: Record<string, unknown>): Instruction => ({ program, parsed: { type, info } });
const pay = (source: string, destination: string, lamports: number) => step("system", "transfer", { source, destination, lamports });
const give = (source: string, destination: string, amount: string, authority: string = ME) =>
  step("spl-token", "transferChecked", { source, destination, authority, mint: USDC, tokenAmount: { amount, decimals: 6 } });

const balances = [
  { accountIndex: 2, mint: USDC, owner: ME, uiTokenAmount: { amount: "1", decimals: 6 } },
  { accountIndex: 3, mint: USDC, owner: LAN, uiTokenAmount: { amount: "1", decimals: 6 } },
];
const transaction = (instructions: Instruction[], meta: Partial<NonNullable<SolanaTransaction["meta"]>> = {}): SolanaTransaction => ({
  blockTime: 1_790_000_000,
  transaction: { signatures: [SIGNATURE], message: { accountKeys: [ME, { pubkey: LAN }, MINE, HERS], instructions } },
  meta: { innerInstructions: null, preTokenBalances: balances, postTokenBalances: balances, ...meta },
});
const moves = async (...args: Parameters<typeof transaction>) =>
  (await movesIn(transaction(...args), ME)).map(({ from, to, amount, mint }) => [from, to, String(amount), mint]);

describe("what moved in a transaction", () => {
  it("is SOL between two people", async () => {
    expect(await movesIn(transaction([pay(ME, LAN, 1_000_000)]), ME)).toEqual([
      { id: `${SIGNATURE}:0`, hash: SIGNATURE, at: 1_790_000_000_000, from: ME, to: LAN, amount: 1_000_000n, mint: null, decimals: 9 },
    ]);
  });

  it("is a token between the owners, not between the places where they keep it", async () => {
    expect(await moves([give(MINE, HERS, "75000000")])).toEqual([[ME, LAN, "75000000", USDC]]);
    expect(await moves([give(HERS, MINE, "5", LAN)])).toEqual([[LAN, ME, "5", USDC]]);
    // The older instruction does not say which token it is.
    const older = step("spl-token", "transfer", { source: MINE, destination: HERS, authority: ME, amount: "7" });
    expect(await moves([older])).toEqual([[ME, LAN, "7", USDC]]);
  });

  it("is still known when somebody closed the place that it came from", async () => {
    expect(await moves([give(MINE, HERS, "9")], { postTokenBalances: [balances[1]] })).toEqual([[ME, LAN, "9", USDC]]);
  });

  it("can be hidden inside a program, and in many small steps", async () => {
    const swap = { program: "a-market" };
    const inner = [{ index: 0, instructions: [give(MINE, HERS, "10"), give(MINE, HERS, "5"), pay(LAN, ME, 20_000)] }];
    expect(await moves([swap], { innerInstructions: inner })).toEqual([
      [ME, LAN, "15", USDC],
      [LAN, ME, "20000", null],
    ]);
  });

  it("comes from nobody when it is new, and goes there when it is burned", async () => {
    const made = step("spl-token", "mintTo", { account: MINE, mint: USDC, amount: "3", mintAuthority: LAN });
    const burned = step("spl-token", "burnChecked", { account: MINE, mint: USDC, authority: ME, tokenAmount: { amount: "2", decimals: 6 } });
    expect(await moves([made, burned])).toEqual([
      [NOBODY, ME, "3", USDC],
      [ME, NOBODY, "2", USDC],
    ]);
  });

  it("is nothing when it stays with one person, or is about others", async () => {
    expect(await moves([pay(ME, MINE, 1_000_000)])).toEqual([]);
    expect(await moves([pay(LAN, HERS, 1_000_000), pay(LAN, USDC, 1_000_000)])).toEqual([]);
  });

  it("leaves out the crumbs that advertisers send, but not what this person sent", async () => {
    expect(await moves([pay(LAN, ME, 5)])).toEqual([]);
    expect(await moves([pay(ME, LAN, 5)])).toEqual([[ME, LAN, "5", null]]);
  });

  it("is nothing we can show when a part is broken", async () => {
    const good = transaction([pay(ME, LAN, 1_000_000)]);
    expect(await movesIn({ ...good, blockTime: null }, ME)).toEqual([]);
    expect(await movesIn({ ...good, meta: null }, ME)).toEqual([]);
    expect(await movesIn({ ...good, transaction: { ...good.transaction, signatures: ["nonsense"] } }, ME)).toEqual([]);
    expect(await moves([pay(ME, LAN, -5), pay(ME, "nonsense", 5), step("system", "transfer", {}), { program: "system", parsed: "a memo" }])).toEqual([]);
  });
});

describe("what moved, when it is an NFT that is no token", () => {
  const [KITE, KITES, TREE] = [HERS, USDC, MINE] as SolanaAddress[];
  const LOG = "noopb9bkMVfRPU8AsbpTUg8AQkHtKwMYZiFUjNRtMmV";
  const write = (...parts: (Uint8Array | number[] | string)[]) =>
    getBase58Decoder().decode(Buffer.concat(parts.map((part) => (typeof part === "string" ? Buffer.from(part, "hex") : Buffer.from(part)))));
  const run = (programId: string, accounts: string[], data: string): Instruction => ({ programId, accounts, data });
  const nft = async (steps: Instruction[]) => (await movesIn(transaction(steps), ME)).map(({ from, to, mint, piece }) => ({ from, to, mint, ...piece }));
  const kind = { standard: "Core NFT" };

  it("is a Core NFT that changes hands, is made or is burned", async () => {
    // Its own address stands for an account that was left out.
    expect(await nft([run(CORE, [KITE, KITES, ME, CORE, LAN], write([14, 0]))])).toEqual([{ from: ME, to: LAN, mint: KITE, ...kind }]);
    expect(await nft([run(CORE, [KITE, KITES, LAN, LAN, HERS], write([14, 0]))])).toEqual([]);
    expect(await nft([run(CORE, [KITE, KITES, LAN, LAN, ME], write([14, 0]))])).toEqual([{ from: LAN, to: ME, mint: KITE, ...kind }]);
    expect(await nft([run(CORE, [KITE, CORE, ME, CORE], write([12, 0]))])).toEqual([{ from: ME, to: NOBODY, mint: KITE, ...kind }]);
    const made = write([20, 0], text("Phoenix Kite"), text("https://kites.example.com/1"));
    expect(await nft([run(CORE, [KITE, KITES, LAN, LAN, ME], made)])).toEqual([
      { from: NOBODY, to: ME, mint: KITE, ...kind, name: "Phoenix Kite", page: "https://kites.example.com/1" },
    ]);
  });

  it("is a compressed one, which only has a number in a tree", async () => {
    const mint = await findCompressed(TREE, 5n);
    const compressed = { standard: "Compressed NFT", mint };
    const sent = write("a334c8e78c0345ba", new Uint8Array(96), new Uint8Array(getU64Encoder().encode(5)), [5, 0, 0, 0]);
    expect(await nft([run(BUBBLEGUM, [HERS, ME, ME, LAN, TREE], sent)])).toEqual([{ from: ME, to: LAN, ...compressed }]);
    const second = write("772806ebeaddf831", new Uint8Array(96), [1], new Uint8Array(32), [1, 0], new Uint8Array(getU64Encoder().encode(5)), [5, 0, 0, 0]);
    expect(await nft([run(BUBBLEGUM, [HERS, LAN, BUBBLEGUM, LAN, LAN, ME, TREE], second)])).toEqual([{ from: LAN, to: ME, ...compressed }]);
  });

  it("is a new compressed one, whose address is in the log after it", async () => {
    const make = (name: string) => run(BUBBLEGUM, [HERS, ME, ME, TREE], write("9162c076b8937668", text(name), text("KITE"), text("https://kites.example.com/1")));
    const log = async (number: bigint) => run(LOG, [], write(new Uint8Array(9), Buffer.from(getAddressEncoder().encode(await findCompressed(TREE, number))), new Uint8Array(209 - 41)));
    const found = await nft([make("First"), await log(1n), make("Second"), run(LOG, [], write([1, 2, 3])), await log(2n)]);
    expect(found.map(({ from, to, mint, name }) => [from, to, mint, name])).toEqual([
      [NOBODY, ME, await findCompressed(TREE, 1n), "First"],
      [NOBODY, ME, await findCompressed(TREE, 2n), "Second"],
    ]);
  });

  it("is nothing when the step is broken or does something else", async () => {
    for (const data of ["", "0", write([14]), write([3, 1, 2]), write("a334c8e78c0345ba"), write("9162c076b8937668", [255, 255, 255, 255])]) {
      expect(await nft([run(BUBBLEGUM, [ME, ME, ME, LAN, TREE], data)]), data).toEqual([]);
      expect(await nft([run(CORE, [KITE], data)]), data).toEqual([]);
    }
  });
});

const metaplex = (name: string, symbol: string) => raw(TOKEN_METADATA, metaplexPage({ name, symbol })).data;

it("reads the name of a token from the token itself, or from Metaplex", () => {
  const own = { parsed: { info: { extensions: [{ extension: "transferFeeConfig" }, { extension: "tokenMetadata", state: { name: "Pay USD", symbol: "PYUSD" } }] } } };
  expect(readMint(own, null)).toEqual({ name: "Pay USD", symbol: "PYUSD", nft: null });
  expect(readMint({ parsed: { info: {} } }, metaplex("USD Coin", "USDC"))).toEqual({ name: "USD Coin", symbol: "USDC", nft: null });
  expect(readMint(null, metaplex("\u202eevil", ""))).toEqual({ name: "evil", symbol: "evil", nft: null });
  for (const broken of [null, undefined, ["AAAA", "base64"], [7], "text"]) expect(readMint(null, broken)).toEqual({ name: "", symbol: "", nft: null });
});

it("knows an NFT from a token by how many there can be", () => {
  const info = (supply: string, decimals = 0, extensions?: object[]) => ({ parsed: { info: { supply, decimals, extensions } } });
  const page = (kind?: number) => raw(TOKEN_METADATA, metaplexPage({ name: "Phoenix Kite", kind })).data;
  const standard = (...args: Parameters<typeof readMint>) => readMint(...args).nft?.standard;
  expect(standard(info("1"), page(0))).toBe("NFT");
  expect(standard(info("1"), page())).toBe("NFT");
  expect(standard(info("1"), page(4))).toBe("Programmable NFT");
  expect(standard(info("1"), null)).toBe("NFT");
  // Somebody burned it. The history still has it.
  expect(standard(info("0"), page(0))).toBe("NFT");
  expect([standard(info("2"), page()), standard(info("1", 6), page()), standard(info("1"), page(1)), standard(info("1"), page(2))]).toEqual(new Array(4).fill(undefined));
  const own = info("1", 0, [
    { extension: "tokenMetadata", state: { name: "Kite", symbol: "K", uri: "https://kites.example.com/1" } },
    { extension: "tokenGroupMember", state: { group: USDC } },
  ]);
  expect(readMint(own, null).nft).toEqual({ standard: "NFT", page: "https://kites.example.com/1", group: USDC });
});

it("takes adverts for spam, and leaves names of real collections alone", () => {
  for (const name of ["Claim at jup-drop.xyz", "$5,000 USDC", "1000 JUP Airdrop", "Voucher", "www.sol.example", "Visit solgift.fun"]) {
    expect(looksLikeSpam([name, "No collection"]), name).toBe(true);
  }
  for (const name of ["Mad Lads #1", "Claynosaurz", "SMB Gen2", "Dr. Who", "y00t #4718", "REVENANT // 15", "DeGods Ordinals", "Proclaimed", "Okay Bears"]) {
    expect(looksLikeSpam([name, "Famous Fox Federation"], "See more at https://kites.example.com"), name).toBe(false);
  }
  expect(looksLikeSpam(["JUP"], "Claim your reward at jup.example.com")).toBe(true);
});

describe("the routes, for somebody with a Solana account", () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- some have a list, and some one object
  type Call = { method: string; params: any };
  let fake: Awaited<ReturnType<typeof startFakeAlchemy>>;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the same
  let answers: Record<string, (params: any, network: string) => unknown>;
  let tokens: (network: string) => unknown[];

  beforeEach(async () => {
    tokens = () => [];
    answers = { getMultipleAccounts: () => ({ value: [null, { data: metaplex("USD Coin", "USDC") }] }) };
    fake = await startFakeAlchemy(({ kind, network, body }: Ask) => {
      if (kind === "tokens") return { body: { data: { tokens: body.addresses[0].networks.flatMap(tokens) } } };
      const { method, params } = body as Call;
      const result = answers[method]?.(params, network!);
      return result === undefined ? { status: 403, body: {} } : { body: { jsonrpc: "2.0", id: 1, result } };
    });
    for (const [name, value] of Object.entries({ ...fake.env, SESSION_SECRET: SECRET })) vi.stubEnv(name, value);
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    await fake.stop();
  });

  const ask = async (route: typeof getHistory, query: string, accounts = {}) => {
    const response = await route(requestFrom(`/api?${query}`, await cookieOf({ solana: ME, ...accounts })));
    return { status: response.status, body: await response.json() };
  };

  it("read the history page by page, with names", async () => {
    answers.getTransactionsForAddress = () => ({ data: [transaction([give(HERS, MINE, "75000000", LAN)])], paginationToken: "464946775:203" });
    const { body } = await ask(getHistory, `address=${ME}`);
    expect(body).toMatchObject({
      unavailable: [],
      completeSince: 1_790_000_000_000,
      transfers: [
        { id: `solana:${SIGNATURE}:0`, from: LAN, to: ME, amount: "75000000", token: { chainId: "solana", address: USDC, symbol: "USDC", decimals: 6 } },
      ],
    });

    answers.getTransactionsForAddress = () => ({ data: [], paginationToken: null });
    const second = await ask(getHistory, new URLSearchParams({ address: ME, after: body.next }).toString());
    expect(second.body).toEqual({ transfers: [], completeSince: 0, next: null, unavailable: [] });
    const pages = fake.asked.filter(({ body }) => body.method === "getTransactionsForAddress").map(({ body }) => body.params[1].paginationToken);
    expect(pages).toEqual([undefined, "464946775:203"]);
  });

  it("read the history also when a newer kind of transaction is in it", async () => {
    // Solana refuses the page if one of them is newer than what the question allows.
    const newest = 2;
    answers.getTransactionsForAddress = (params) =>
      params[1].maxSupportedTransactionVersion < newest
        ? undefined
        : { data: [transaction([pay(LAN, ME, 1_000_000)])], paginationToken: null };
    const { body } = await ask(getHistory, `address=${ME}`);
    expect(body).toMatchObject({ unavailable: [], transfers: [{ from: LAN, to: ME, amount: "1000000" }] });
  });

  it("ask every network about the account that it knows", async () => {
    tokens = (network) => [{ network, tokenAddress: null, tokenBalance: "5", tokenMetadata: null, tokenPrices: [] }];
    const both = `address=${EVM}&address=${ME}`;
    const { body } = await ask(getTokens, `${both}&networks=1,solana`, { evm: EVM });
    expect(body.tokens.map(({ chainId, symbol, decimals }: Record<string, unknown>) => [chainId, symbol, decimals])).toEqual([
      [1, "ETH", 18],
      ["solana", "SOL", 9],
    ]);
    expect(fake.asked.map(({ body }) => body.addresses[0])).toEqual(
      expect.arrayContaining([
        { address: EVM, networks: ["eth-mainnet"] },
        { address: ME, networks: ["solana-mainnet"] },
      ]),
    );
    expect(fake.asked).toHaveLength(2);
  });

  it("only read the networks that are shown, and that one of the accounts works on", async () => {
    await ask(getTokens, `address=${ME}&networks=1,84532,solana`, { evm: EVM });
    expect(fake.asked.map(({ body }) => body.addresses[0].networks)).toEqual([["solana-mainnet"]]);
    expect((await ask(getTokens, `address=${ME}&networks=1`)).body).toEqual({ tokens: [], unavailable: [] });
    expect((await ask(getTokens, `address=${ME}&networks=`)).body).toEqual({ tokens: [], unavailable: [] });
    expect(await ask(getTokens, `address=${ME}&networks=1,999`)).toEqual({ status: 400, body: { problem: "unknown-network" } });
    expect(fake.asked).toHaveLength(1);
  });

  it("answer nobody who also asks about an account of somebody else", async () => {
    expect((await ask(getTokens, `address=${ME}&address=${EVM}`)).status).toBe(403);
    expect((await ask(getTokens, `address=${LAN}`)).status).toBe(403);
    expect((await ask(getTokens, "")).status).toBe(403);
    expect(fake.asked).toEqual([]);
  });

  it("ask Devnet itself, because Alchemy has no list of tokens there", async () => {
    const held = (amount: string) => ({ account: { data: { parsed: { info: { mint: USDC, tokenAmount: { amount, decimals: 6 } } } } } });
    answers.getBalance = () => ({ value: 2_000_000_000 });
    answers.getTokenAccountsByOwner = (params) =>
      ({ value: params[1].programId.startsWith("TokenkegQ") ? [held("40"), held("2"), held("0")] : [] });
    const { body } = await ask(getTokens, `address=${ME}&networks=solana-devnet`);
    expect(body).toMatchObject({
      unavailable: [],
      tokens: [
        { chainId: "solana-devnet", address: null, symbol: "SOL", balance: "2000000000" },
        { chainId: "solana-devnet", address: USDC, symbol: "USDC", name: "USD Coin", balance: "42", price: null },
      ],
    });
    expect(new Set(fake.asked.map(({ network }) => network))).toEqual(new Set(["solana-devnet"]));

    delete answers.getBalance;
    expect(await ask(getTokens, `address=${ME}&networks=solana-devnet`)).toEqual({ status: 502, body: { problem: "refused" } });
  });

  describe("and with NFTs", () => {
    const [KITE, OTHER, KITES] = ["6o95ZvowGsV6CX8tByshF7E9nFpwHGaTYiyjFXHwJsAU", HERS, "2kf9iEFDyg1tPTEZmZgAwRtLbDa2b9PpGVJXkfyUKhTJ"] as SolanaAddress[];
    let accounts: Record<string, unknown>;
    const single = (supply = "1") => ({ data: { parsed: { info: { decimals: 0, supply } } } });
    const held = (mint: string, amount = "1", decimals = 0) => ({ pubkey: MINE, account: { data: { parsed: { info: { mint, tokenAmount: { amount, decimals } } } } } });
    const listed = (id: string, more: object = {}) => ({
      id,
      interface: "V1_NFT",
      content: {
        json_uri: "https://kites.example.com/1.json",
        links: { image: "https://kites.example.com/1.png" },
        metadata: { name: "Phoenix Kite", description: "Made to fly.", attributes: [{ trait_type: "Wind", value: "South" }] },
      },
      grouping: [{ group_key: "collection", group_value: KITES, collection_metadata: { name: "Kites of Huế" } }],
      ...more,
    });

    beforeEach(async () => {
      accounts = {
        [KITE]: single(),
        [await findMetadata(KITE)]: raw(TOKEN_METADATA, metaplexPage({ name: "Phoenix Kite", kind: 4, collection: { address: KITES, isAgreed: true } })),
        [KITES]: single(),
        [await findMetadata(KITES)]: raw(TOKEN_METADATA, metaplexPage({ name: "Kites of Huế" })),
      };
      answers.getMultipleAccounts = ([addresses]) => ({ value: addresses.map((address: string) => accounts[address] ?? null) });
      answers.getTokenAccountsByOwner = () => ({ value: [] });
    });

    it("hang them on the wall, page by page", async () => {
      const more = Array.from({ length: 46 }, (_, index) => listed(KITE, { id: undefined, name: index }));
      answers.getAssetsByOwner = ({ page }) => ({
        items:
          page === 2
            ? [listed(OTHER, { grouping: [], content: {}, compression: { compressed: true } })]
            : [listed(KITE), listed(KITES, { burnt: true }), listed(KITES, { interface: "MplCoreCollection" }), listed(USDC, { interface: "FungibleToken" }), ...more],
      });
      const { body } = await ask(getNfts, `address=${ME}&networks=solana`);
      expect(body).toMatchObject({ unavailable: [], partial: [], next: '{"solana":"2"}' });
      expect(body.nfts).toEqual([
        {
          chainId: "solana",
          contract: KITE,
          tokenId: "0",
          balance: "1",
          name: "Phoenix Kite",
          collection: "Kites of Huế",
          group: KITES,
          standard: "NFT",
          description: "Made to fly.",
          traits: [{ name: "Wind", value: "South" }],
          isSpam: false,
          picture: { small: expect.stringMatching(/^\/api\/picture\?of=picture&from=https%3A%2F%2Fkites\.example\.com%2F1\.png&seal=/), large: expect.any(String) },
        },
      ]);
      const second = await ask(getNfts, new URLSearchParams({ address: ME, networks: "solana", after: body.next }).toString());
      expect(second.body.next).toBeNull();
      expect(second.body.nfts[0]).toMatchObject({ contract: OTHER, name: "NFT 3h1z…p5UG", collection: "No collection", group: null, standard: "Compressed NFT", picture: null });
    });

    it("still find those that are tokens when the service does not answer, and say that some are missing", async () => {
      answers.getTokenAccountsByOwner = (params) =>
        ({ value: params[1].programId.startsWith("TokenkegQ") ? [held(KITE), held(USDC, "5", 6), held(OTHER, "0")] : [] });
      const { body } = await ask(getNfts, `address=${ME}&networks=solana`);
      expect(body).toMatchObject({
        unavailable: [],
        partial: ["solana"],
        next: null,
        nfts: [{ contract: KITE, name: "Phoenix Kite", collection: "Kites of Huế", group: KITES, standard: "Programmable NFT", description: null, traits: [] }],
      });
      expect(body.nfts[0].picture.small).toContain("of=page");
      // The next page of a list cannot come from another list.
      const second = await ask(getNfts, new URLSearchParams({ address: ME, networks: "solana", after: '{"solana":"2"}' }).toString());
      expect(second).toEqual({ status: 502, body: { problem: "refused" } });
    });

    it("keep them out of the list of tokens", async () => {
      const entry = (network: string, tokenAddress: string, tokenBalance: string) => ({ network, tokenAddress, tokenBalance, tokenMetadata: { decimals: 0, name: "?", symbol: "?" }, tokenPrices: [] });
      tokens = (network) => [entry(network, KITE, "1"), entry(network, OTHER, "1"), entry(network, USDC, "7")];
      accounts[OTHER] = single("1000");
      const found = async (network: string) =>
        (await ask(getTokens, `address=${ME}&networks=${network}`)).body.tokens.flatMap(({ address }: { address: string }) => address ?? []);
      expect(await found("solana")).toEqual([OTHER, USDC]);

      answers.getBalance = () => ({ value: 1 });
      answers.getTokenAccountsByOwner = (params) => ({ value: params[1].programId.startsWith("TokenkegQ") ? [held(KITE), held(OTHER), held(USDC, "7")] : [] });
      expect(await found("solana-devnet")).toEqual([OTHER, USDC]);
    });

    it("name them in the history", async () => {
      const swap: Instruction = { programId: CORE, accounts: [OTHER, KITES, ME, ME, LAN], data: getBase58Decoder().decode(Uint8Array.from([14, 0])) };
      const kite = step("spl-token", "transferChecked", { source: HERS, destination: MINE, authority: LAN, mint: KITE, tokenAmount: { amount: "1", decimals: 0 } });
      answers.getTransactionsForAddress = () => ({ data: [transaction([swap, kite])], paginationToken: null });
      accounts[OTHER] = raw(CORE, coreAsset(LAN, "Claim at free-kites.xyz", USDC));
      accounts[USDC] = raw(CORE, coreCollection("Free Kites"));
      const { body } = await ask(getHistory, `address=${ME}&networks=solana`);
      expect(body.transfers).toMatchObject([
        { from: ME, to: LAN, amount: "1", token: { address: OTHER, symbol: "Free Kites", decimals: 0 }, nft: { tokenId: "0", standard: "Core NFT", name: "Claim at free-kites.xyz", isSpam: true } },
        { from: LAN, to: ME, amount: "1", token: { address: KITE, symbol: "Kites of Huế" }, nft: { standard: "Programmable NFT", name: "Phoenix Kite", isSpam: false } },
      ]);
    });

    it("tell how one of them came here, also when a transfer did not name it", async () => {
      const older = step("spl-token", "transfer", { source: HERS, destination: MINE, authority: LAN, amount: "1" });
      const places = [
        { accountIndex: 2, mint: KITE, owner: ME, uiTokenAmount: { amount: "1", decimals: 0 } },
        { accountIndex: 3, mint: KITE, owner: LAN, uiTokenAmount: { amount: "0", decimals: 0 } },
      ];
      const found = transaction([older, pay(ME, LAN, 1_000_000)], { preTokenBalances: places, postTokenBalances: places });
      answers.getTokenAccountsByOwner = () => ({ value: [{ pubkey: MINE }] });
      answers.getTransactionsForAddress = ([address]) => ({ data: address === MINE ? [found] : [] });
      const { body } = await ask(getHistory, `address=${ME}&nft=solana:${KITE}:0`);
      expect(body.transfers).toMatchObject([{ from: LAN, to: ME, amount: "1", nft: { name: "Phoenix Kite" } }]);
    });

    it("find the past of a compressed one through its tree", async () => {
      const compressed = await findCompressed(USDC, 5n);
      const data = getBase58Decoder().decode(Buffer.concat([Buffer.from("a334c8e78c0345ba", "hex"), Buffer.alloc(96), Buffer.from(getU64Encoder().encode(5)), Buffer.alloc(4)]));
      answers.getTransactionsForAddress = () => ({ data: [] });
      answers.getAssetSignatures = ({ id }) => ({ items: id === compressed ? [[SIGNATURE, "Transfer"], [SIGNATURE, "Transfer"]] : [] });
      answers.getTransaction = () => transaction([{ programId: BUBBLEGUM, accounts: [HERS, LAN, LAN, ME, USDC], data }]);
      answers.getAssets = ({ ids }) => ids.map((id: string) => listed(id, { compression: { compressed: true } }));
      const { body } = await ask(getHistory, `address=${ME}&nft=solana:${compressed}:0`);
      expect(body.transfers).toMatchObject([{ from: LAN, to: ME, nft: { name: "Phoenix Kite", standard: "Compressed NFT", collection: "Kites of Huế" } }]);
      expect(fake.asked.filter(({ body }) => body.method === "getTransaction")).toHaveLength(1);
    });
  });
});
