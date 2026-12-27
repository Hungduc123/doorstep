import { findAssociatedTokenPda, parseTransferCheckedInstruction, TOKEN_PROGRAM_ADDRESS } from "@solana-program/token";
import { parseTransferSolInstruction, SYSTEM_PROGRAM_ADDRESS } from "@solana-program/system";
import { beforeEach, describe, expect, it } from "vitest";
import type { SolanaAddress } from "@/wallet/address";
import { judge } from "@/wallet/check";
import { TOKEN_2022_PROGRAM_ADDRESS } from "@/wallet/solana/accounts";
import { explainError, planTransfer } from "@/wallet/solana/facts";
import type { SolanaDraft } from "@/wallet/transfer";
import { fakeSolana, holding, mint, program, readWire, wallet } from "../support/fake-solana";

const ME = "EfnWYCroPXr49sT9FZ795EVb2bPNWWU3vfTrPPeejjPw" as SolanaAddress;
const LAN = "DNRbnb47E95rS3MxioThHTzBFyaAgpYwyFBG7YzhmSGU" as SolanaAddress;
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v" as SolanaAddress;
const MINE = "8q9UsPDnBXk3BeD2V8xMNgbNxqGVZZVSUEnkVPfHUDLi" as SolanaAddress;
const ALSO_MINE = "3h1zGmCwsRJnVk5BuRNMLsPaQu1y2aqXqXDWYCgrp5UG" as SolanaAddress;
const RENT = 890_880;

const sol = { chainId: "solana-devnet", address: null, symbol: "SOL", name: "Solana", decimals: 9, balance: 0n, price: null, logo: null } as const;
const usdc = { ...sol, address: USDC, symbol: "USDC", name: "USD Coin", decimals: 6 };
const draft = (change: Partial<SolanaDraft> = {}): SolanaDraft => ({ from: ME, to: LAN, token: sol, amount: 1_000_000_000n, ...change });

type Accounts = Record<string, unknown>;
let accounts: Accounts;
let held: { pubkey: string; account: unknown }[];
let trial: { err?: unknown; logs?: string[]; accounts?: unknown[]; unitsConsumed?: number };
let fees: number[];
let hers: SolanaAddress;

beforeEach(async () => {
  [hers] = await findAssociatedTokenPda({ owner: LAN, tokenProgram: TOKEN_PROGRAM_ADDRESS, mint: USDC });
  accounts = { [ME]: wallet(5_000_000_000), [LAN]: wallet(1_000_000_000), [USDC]: mint() };
  held = [{ pubkey: MINE, account: holding(100_000_000) }];
  trial = { unitsConsumed: 450 };
  fees = [];
});

const plan = async (sending: SolanaDraft) => {
  const node = fakeSolana({
    getMultipleAccounts: ([addresses]) => ({ value: addresses.map((address: string) => accounts[address] ?? null) }),
    getTokenAccountsByOwner: () => ({ value: held }),
    getRecentPrioritizationFees: () => fees.map((prioritizationFee) => ({ slot: 1, prioritizationFee })),
    getMinimumBalanceForRentExemption: ([size]) => (Number(size) === 0 ? RENT : 2_039_280),
    simulateTransaction: () => ({ value: { err: null, logs: [], accounts: null, ...trial } }),
  });
  const { facts, instructions } = await planTransfer(node.rpc, sending);
  const tried = node.asked.find(({ method }) => method === "simulateTransaction");
  return { facts, instructions, tried: tried && { ...readWire(tried.params[0]), options: tried.params[1] }, findings: judge(sending, facts, []).map(({ id }) => id) };
};

describe("sending SOL", () => {
  it("is tried first, and the wallet gets the same step to sign", async () => {
    const { facts, instructions, tried, findings } = await plan(draft());
    expect(facts).toMatchObject({
      source: "tried",
      refusal: null,
      sender: { before: 5_000_000_000n, after: 4_000_000_000n },
      recipient: { before: 1_000_000_000n, after: 2_000_000_000n, isUsed: true, isContract: false, isNoWallet: false },
      coins: 5_000_000_000n,
      // One signature, and half as many units more than the trial used, at the lowest price.
      fee: 5_000n + 284n,
      deposit: 0n,
    });
    expect(findings).toEqual([]);

    expect(instructions).toHaveLength(3);
    const step = parseTransferSolInstruction(instructions[2] as never);
    expect(step.data.amount).toBe(1_000_000_000n);
    expect([step.accounts.source.address, step.accounts.destination.address]).toEqual([ME, LAN]);
    expect(tried!.payer).toBe(ME);
    expect(tried!.steps[2]).toEqual({ program: SYSTEM_PROGRAM_ADDRESS, accounts: [ME, LAN], data: Array.from(instructions[2].data!) });
    expect(tried!.options).toMatchObject({ replaceRecentBlockhash: true });
  });

  it("pays what others pay, but never a crazy price", async () => {
    fees = [0, 400_000, 400_000, 400_000];
    expect((await plan(draft())).facts.fee).toBe(5_000n + 2_270n);
    fees = [9_000_000_000];
    expect((await plan(draft())).facts.fee).toBe(5_000n + 11_350n);
  });

  it("does not need an account that was used before, but says so", async () => {
    delete accounts[LAN];
    const { facts, findings } = await plan(draft());
    expect(facts.recipient).toMatchObject({ before: 0n, after: 1_000_000_000n, isUsed: false });
    expect(findings).toEqual(["unused-address"]);
  });

  it("says what is missing instead of what the network says", async () => {
    trial = { err: { InstructionError: [2, { Custom: 1 }] } };
    const { facts, findings } = await plan(draft({ amount: 4_999_999_000n }));
    expect(facts.refusal).toBeNull();
    expect(findings).toEqual(["no-money-for-fee"]);

    expect((await plan(draft({ amount: 6_000_000_000n }))).facts.refusal).toEqual({ kind: "balance" });
  });

  it("does not leave so little behind that the network refuses it", async () => {
    expect((await plan(draft({ amount: 4_999_500_000n }))).facts.refusal).toEqual({ kind: "leaves-too-little" });
    // Nothing at all is fine.
    expect((await plan(draft({ amount: 5_000_000_000n - 5_284n }))).facts.refusal).toBeNull();
  });

  it("moves nothing when it goes to yourself", async () => {
    const { facts, findings } = await plan(draft({ to: ME }));
    expect([facts.sender, facts.recipient.after]).toEqual([{ before: 5_000_000_000n, after: 5_000_000_000n }, 5_000_000_000n]);
    expect(findings).toEqual(["yourself"]);
  });
});

describe("sending a token", () => {
  const sending = draft({ token: usdc, amount: 60_000_000n });

  it("shows the balances from the trial, also when the token keeps a part", async () => {
    accounts[hers] = holding(1_000_000);
    trial = { accounts: [holding(58_000_000), holding(40_000_000)], unitsConsumed: 6_000 };
    const { facts, instructions, findings } = await plan(sending);
    expect(facts).toMatchObject({
      sender: { before: 100_000_000n, after: 40_000_000n },
      recipient: { before: 1_000_000n, after: 58_000_000n },
      deposit: 0n,
      coins: 5_000_000_000n,
    });
    expect(findings).toEqual(["less-arrives"]);
    const step = parseTransferCheckedInstruction(instructions[2] as never);
    expect(step.data).toMatchObject({ amount: 60_000_000n, decimals: 6 });
    expect(step.accounts).toMatchObject({ source: { address: MINE }, mint: { address: USDC }, destination: { address: hers }, authority: { address: ME } });
  });

  it("opens a place for it when the recipient has none, and says what that costs", async () => {
    trial = { accounts: [holding(60_000_000, 1_500_000), holding(40_000_000)], unitsConsumed: 25_000 };
    const { facts, instructions, tried } = await plan(sending);
    expect(facts).toMatchObject({ refusal: null, deposit: 1_500_000n, recipient: { before: 0n, after: 60_000_000n } });
    expect(instructions).toHaveLength(4);
    expect(tried!.options.accounts.addresses).toEqual([hers, MINE]);

    // Without enough for the deposit it cannot work, whatever the trial says.
    accounts[ME] = wallet(1_000_000);
    trial = { err: { InstructionError: [2, { Custom: 1 }] }, unitsConsumed: 5_000 };
    expect((await plan(sending)).findings).toEqual(["no-money-for-fee"]);
  });

  it("takes it from several places when one is not enough, the largest first", async () => {
    held = [
      { pubkey: ALSO_MINE, account: holding(20_000_000) },
      { pubkey: MINE, account: holding(50_000_000) },
    ];
    accounts[hers] = holding(0);
    trial = { accounts: [holding(60_000_000), holding(0), holding(10_000_000)], unitsConsumed: 9_000 };
    const { facts, instructions } = await plan(sending);
    expect(facts.sender).toEqual({ before: 70_000_000n, after: 10_000_000n });
    const parts = instructions.slice(2).map((step) => parseTransferCheckedInstruction(step as never));
    expect(parts.map(({ accounts: { source }, data }) => [source.address, data.amount])).toEqual([
      [MINE, 50_000_000n],
      [ALSO_MINE, 10_000_000n],
    ]);
  });

  it("uses the program that the token belongs to", async () => {
    accounts[USDC] = mint(TOKEN_2022_PROGRAM_ADDRESS);
    const { instructions } = await plan(sending);
    expect(instructions.at(-1)!.programAddress).toBe(TOKEN_2022_PROGRAM_ADDRESS);
    accounts[USDC] = wallet(1);
    await expect(plan(sending)).rejects.toThrow("does not know this token");
  });

  it("does not even try without enough of it", async () => {
    const { facts, tried, instructions } = await plan(draft({ token: usdc, amount: 100_000_001n }));
    expect(facts.refusal).toEqual({ kind: "balance" });
    expect([tried, instructions]).toEqual([undefined, []]);
  });

  it("says that the fee is missing when there is no SOL at all", async () => {
    delete accounts[ME];
    const { tried, findings } = await plan(sending);
    expect(tried).toBeUndefined();
    expect(findings).toEqual(["no-money-for-fee"]);
  });
});

describe("a place that is no wallet", () => {
  it("stops everything that would get lost there", async () => {
    for (const account of [program(), mint(), holding(5), { ...wallet(1), owner: "Sysvar1111111111111111111111111111111111111" }]) {
      accounts[LAN] = account;
      expect((await plan(draft())).findings).toEqual(["no-wallet", "contract"]);
    }
    accounts[USDC] = mint();
    accounts[LAN] = wallet(1);
    expect((await plan(draft({ to: USDC, token: usdc, amount: 1n }))).findings).toContain("token-contract");
  });

  it("asks about an address that has no key, because it can be a shared wallet", async () => {
    // Where a program keeps something. Nobody can have the key to such an address.
    expect((await plan(draft({ to: hers }))).facts.recipient).toMatchObject({ isContract: true, isNoWallet: false });
  });
});

it("turns the answer of the network into a reason", () => {
  expect(explainError({ InsufficientFundsForRent: { account_index: 0 } }, [])).toEqual({ kind: "leaves-too-little" });
  expect(explainError({ InsufficientFundsForRent: { account_index: 1n } }, [])).toEqual({ kind: "too-little" });
  expect(explainError("InsufficientFundsForFee", null)).toEqual({ kind: "balance" });
  expect(explainError({ InstructionError: [2, { Custom: 1n }] }, [])).toEqual({ kind: "balance" });
  expect(explainError({ InstructionError: [2, { Custom: 17 }] }, [])).toEqual({ kind: "blocked" });
  expect(explainError({ InstructionError: [2, { Custom: 5 }] }, ["Program log: Error: Not today", "Program x failed"])).toEqual({ kind: "other", words: "Not today" });
  expect(explainError({ InstructionError: [2, "ProgramFailedToComplete"] }, null)).toEqual({ kind: "other", words: "ProgramFailedToComplete" });
  expect(explainError({ InstructionError: [2, { Custom: 99 }] }, [])).toEqual({ kind: "no-reason" });
});
