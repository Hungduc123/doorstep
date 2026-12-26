import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as getHistory } from "@/app/api/history/route";
import { GET as getTokens } from "@/app/api/tokens/route";
import { movesIn, readMint, type SolanaTransaction } from "@/server/solana";
import type { SolanaAddress } from "@/wallet/address";
import { type Ask, startFakeAlchemy } from "../support/fake-alchemy";
import { cookieOf, requestFrom, SECRET } from "../support/session";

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
const moves = (...args: Parameters<typeof transaction>) =>
  movesIn(transaction(...args), ME).map(({ from, to, amount, mint }) => [from, to, String(amount), mint]);

describe("what moved in a transaction", () => {
  it("is SOL between two people", () => {
    expect(movesIn(transaction([pay(ME, LAN, 1_000_000)]), ME)).toEqual([
      { id: `${SIGNATURE}:0`, hash: SIGNATURE, at: 1_790_000_000_000, from: ME, to: LAN, amount: 1_000_000n, mint: null, decimals: 9 },
    ]);
  });

  it("is a token between the owners, not between the places where they keep it", () => {
    expect(moves([give(MINE, HERS, "75000000")])).toEqual([[ME, LAN, "75000000", USDC]]);
    expect(moves([give(HERS, MINE, "5", LAN)])).toEqual([[LAN, ME, "5", USDC]]);
    // The older instruction does not say which token it is.
    const older = step("spl-token", "transfer", { source: MINE, destination: HERS, authority: ME, amount: "7" });
    expect(moves([older])).toEqual([[ME, LAN, "7", USDC]]);
  });

  it("is still known when somebody closed the place that it came from", () => {
    expect(moves([give(MINE, HERS, "9")], { postTokenBalances: [balances[1]] })).toEqual([[ME, LAN, "9", USDC]]);
  });

  it("can be hidden inside a program, and in many small steps", () => {
    const swap = { program: "a-market" };
    const inner = [{ index: 0, instructions: [give(MINE, HERS, "10"), give(MINE, HERS, "5"), pay(LAN, ME, 20_000)] }];
    expect(moves([swap], { innerInstructions: inner })).toEqual([
      [ME, LAN, "15", USDC],
      [LAN, ME, "20000", null],
    ]);
  });

  it("comes from nobody when it is new, and goes there when it is burned", () => {
    const made = step("spl-token", "mintTo", { account: MINE, mint: USDC, amount: "3", mintAuthority: LAN });
    const burned = step("spl-token", "burnChecked", { account: MINE, mint: USDC, authority: ME, tokenAmount: { amount: "2", decimals: 6 } });
    expect(moves([made, burned])).toEqual([
      [NOBODY, ME, "3", USDC],
      [ME, NOBODY, "2", USDC],
    ]);
  });

  it("is nothing when it stays with one person, or is about others", () => {
    expect(moves([pay(ME, MINE, 1_000_000)])).toEqual([]);
    expect(moves([pay(LAN, HERS, 1_000_000), pay(LAN, USDC, 1_000_000)])).toEqual([]);
  });

  it("leaves out the crumbs that advertisers send, but not what this person sent", () => {
    expect(moves([pay(LAN, ME, 5)])).toEqual([]);
    expect(moves([pay(ME, LAN, 5)])).toEqual([[ME, LAN, "5", null]]);
  });

  it("is nothing we can show when a part is broken", () => {
    const good = transaction([pay(ME, LAN, 1_000_000)]);
    expect(movesIn({ ...good, blockTime: null }, ME)).toEqual([]);
    expect(movesIn({ ...good, meta: null }, ME)).toEqual([]);
    expect(movesIn({ ...good, transaction: { ...good.transaction, signatures: ["nonsense"] } }, ME)).toEqual([]);
    expect(moves([pay(ME, LAN, -5), pay(ME, "nonsense", 5), step("system", "transfer", {}), { program: "system", parsed: "a memo" }])).toEqual([]);
  });
});

/** An account of Metaplex: a kind, two addresses, and three texts with zeros after them. */
const metaplex = (name: string, symbol: string) => {
  const text = (value: string, length: number) => {
    const size = Buffer.alloc(4);
    size.writeUInt32LE(length);
    return Buffer.concat([size, Buffer.from(value), Buffer.alloc(length - Buffer.byteLength(value))]);
  };
  return [Buffer.concat([Buffer.alloc(65, 1), text(name, 32), text(symbol, 10), text("https://x.example", 200)]).toString("base64"), "base64"];
};

it("reads the name of a token from the token itself, or from Metaplex", () => {
  const own = { parsed: { info: { extensions: [{ extension: "transferFeeConfig" }, { extension: "tokenMetadata", state: { name: "Pay USD", symbol: "PYUSD" } }] } } };
  expect(readMint(own, null)).toEqual({ name: "Pay USD", symbol: "PYUSD" });
  expect(readMint({ parsed: { info: {} } }, metaplex("USD Coin", "USDC"))).toEqual({ name: "USD Coin", symbol: "USDC" });
  expect(readMint(null, metaplex("\u202eevil", ""))).toEqual({ name: "evil", symbol: "evil" });
  for (const broken of [null, undefined, ["AAAA", "base64"], [7], "text"]) expect(readMint(null, broken)).toEqual({ name: "", symbol: "" });
});

describe("the routes, for somebody with a Solana account", () => {
  type Call = { method: string; params: unknown[] };
  let fake: Awaited<ReturnType<typeof startFakeAlchemy>>;
  let answers: Record<string, (params: never[], network: string) => unknown>;
  let tokens: (network: string) => unknown[];

  beforeEach(async () => {
    tokens = () => [];
    answers = { getMultipleAccounts: () => ({ value: [null, { data: metaplex("USD Coin", "USDC") }] }) };
    fake = await startFakeAlchemy(({ kind, network, body }: Ask) => {
      if (kind === "tokens") return { body: { data: { tokens: body.addresses[0].networks.flatMap(tokens) } } };
      const { method, params } = body as Call;
      const result = answers[method]?.(params as never[], network!);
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
      (params[1] as { maxSupportedTransactionVersion: number }).maxSupportedTransactionVersion < newest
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
      ({ value: (params[1] as { programId: string }).programId.startsWith("TokenkegQ") ? [held("40"), held("2"), held("0")] : [] });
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
});
