import { getAddressDecoder, getAddressEncoder, getU32Encoder, getU64Encoder } from "@solana/kit";
import { findAssociatedTokenPda, parseTransferCheckedInstruction, TOKEN_PROGRAM_ADDRESS } from "@solana-program/token";
import { beforeEach, describe, expect, it } from "vitest";
import type { SolanaAddress } from "@/wallet/address";
import { judge } from "@/wallet/check";
import type { MovedNft } from "@/wallet/nft";
import { planTransfer } from "@/wallet/solana/facts";
import { BUBBLEGUM, CORE, findCompressed, findMetadata, findTokenRecord, readCoreAsset, readCoreCollection, readMetadata, TOKEN_METADATA } from "@/wallet/solana/programs";
import type { SolanaDraft } from "@/wallet/transfer";
import { fakeSolana, holding, mint, readWire, wallet } from "../support/fake-solana";
import { coreAsset, coreCollection, metaplexPage, raw } from "../support/solana-nfts";

const ME = "EfnWYCroPXr49sT9FZ795EVb2bPNWWU3vfTrPPeejjPw" as SolanaAddress;
const LAN = "DNRbnb47E95rS3MxioThHTzBFyaAgpYwyFBG7YzhmSGU" as SolanaAddress;
const KITE = "6o95ZvowGsV6CX8tByshF7E9nFpwHGaTYiyjFXHwJsAU" as SolanaAddress;
const KITES = "2kf9iEFDyg1tPTEZmZgAwRtLbDa2b9PpGVJXkfyUKhTJ" as SolanaAddress;
const MINE = "8q9UsPDnBXk3BeD2V8xMNgbNxqGVZZVSUEnkVPfHUDLi" as SolanaAddress;
const TREE = "3h1zGmCwsRJnVk5BuRNMLsPaQu1y2aqXqXDWYCgrp5UG" as SolanaAddress;
const RULES = "eBJLFYPxJmMGKuFwpDWkzxZeUrad92kZRC5BJLpzyT9" as SolanaAddress;
const TREES = { first: "cmtDvXumGCrqC1Age74AVPhSRVXJMd8PJS91L8KbNCK", second: "mcmt6YrQEMKw8Mw43FmpRLmf7BqRnFMKmAcbxE3xkAW" };

const nft: MovedNft = { tokenId: "0", standard: "NFT", name: "Phoenix Kite", collection: "Kites", picture: null, isSpam: false };
const draft = (address = KITE, change: Partial<SolanaDraft> = {}): SolanaDraft => ({
  from: ME,
  to: LAN,
  token: { chainId: "solana-devnet", address, symbol: "Kites", decimals: 0, name: "Phoenix Kite", balance: 1n, price: null, logo: null },
  amount: 1n,
  nft,
  ...change,
});

let accounts: Record<string, unknown>;
let trial: { err?: unknown; accounts?: unknown[] };
let asset: unknown;
let proof: unknown;
let hers: SolanaAddress;

beforeEach(async () => {
  [hers] = await findAssociatedTokenPda({ owner: LAN, tokenProgram: TOKEN_PROGRAM_ADDRESS, mint: KITE });
  accounts = { [ME]: wallet(5_000_000_000), [LAN]: wallet(1_000_000_000) };
  trial = {};
  asset = proof = undefined;
});

const plan = async (sending: SolanaDraft) => {
  const node = fakeSolana({
    getAccountInfo: ([address]) => ({ value: accounts[address] ?? null }),
    getMultipleAccounts: ([addresses]) => ({ value: addresses.map((address: string) => accounts[address] ?? null) }),
    getTokenAccountsByOwner: () => ({ value: [{ pubkey: MINE, account: holding(1) }] }),
    getRecentPrioritizationFees: () => [],
    getMinimumBalanceForRentExemption: ([size]) => Number(size) * 1_000,
    getAsset: () => asset,
    getAssetProof: () => proof,
    simulateTransaction: () => ({ value: { err: null, logs: [], accounts: null, unitsConsumed: 60_000, ...trial } }),
  });
  const { facts, instructions } = await planTransfer(node.rpc, sending);
  const tried = node.asked.find(({ method }) => method === "simulateTransaction");
  const step = tried && readWire(tried.params[0]).steps.at(-1);
  return { facts, instructions, step, watched: tried?.params[1].accounts.addresses, findings: judge(sending, facts, []).map(({ id }) => id) };
};

describe("an NFT that is a token", () => {
  beforeEach(async () => {
    accounts[KITE] = mint();
    accounts[await findMetadata(KITE)] = raw(TOKEN_METADATA, metaplexPage({ name: "Phoenix Kite", kind: 0 }));
  });

  it("moves like every other token, to a place that may have to be opened", async () => {
    trial = { accounts: [holding(1), holding(0)] };
    const { facts, instructions, findings } = await plan(draft());
    expect(facts).toMatchObject({ refusal: null, sender: { before: 1n, after: 0n }, recipient: { before: 0n, after: 1n }, deposit: 2_039_280n });
    expect(findings).toEqual([]);
    const { data, accounts: at } = parseTransferCheckedInstruction(instructions.at(-1) as never);
    expect(data).toMatchObject({ amount: 1n, decimals: 0 });
    expect([at.source.address, at.mint.address, at.destination.address, at.authority.address]).toEqual([MINE, KITE, hers, ME]);
  });

  it("stays when somebody has locked it", async () => {
    trial = { err: { InstructionError: [3, { Custom: 17 }] } };
    expect((await plan(draft())).facts.refusal).toEqual({ kind: "locked" });
  });

  it("cannot go to its own address", async () => {
    expect((await plan(draft(KITE, { to: KITE }))).findings).toContain("token-contract");
  });
});

describe("a programmable NFT", () => {
  beforeEach(async () => {
    accounts[KITE] = mint();
    accounts[await findMetadata(KITE)] = raw(TOKEN_METADATA, metaplexPage({ name: "Phoenix Kite", kind: 4, rules: RULES }));
  });

  it("moves through Metaplex, which keeps a record for each place", async () => {
    const [record, theirRecord] = [await findTokenRecord(KITE, MINE), await findTokenRecord(KITE, hers)];
    trial = { accounts: [holding(1), wallet(700_000), holding(0)] };
    const { facts, step, watched } = await plan(draft());
    // Both new accounts are paid for by the sender.
    expect(facts).toMatchObject({ refusal: null, sender: { after: 0n }, recipient: { after: 1n }, deposit: 2_039_280n + 700_000n });
    expect(watched).toEqual([hers, theirRecord, MINE]);
    expect(step!.program).toBe(TOKEN_METADATA);
    expect(step!.accounts.slice(0, 5)).toEqual([MINE, ME, hers, LAN, KITE]);
    expect(step!.accounts.slice(7, 9)).toEqual([record, theirRecord]);
    expect(step!.accounts.at(-1)).toBe(RULES);
    expect(step!.data).toEqual([49, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0]);
  });

  it("stays while it is for sale", async () => {
    trial = { err: { InstructionError: [2, { Custom: 147 }] } };
    expect((await plan(draft())).facts.refusal).toEqual({ kind: "locked" });
  });
});

describe("a Core NFT", () => {
  it("only gets a new owner, together with its collection", async () => {
    accounts[KITE] = raw(CORE, coreAsset(ME, "Phoenix Kite", KITES));
    trial = { accounts: [raw(CORE, coreAsset(LAN, "Phoenix Kite", KITES))] };
    const { facts, step } = await plan(draft());
    expect(facts).toMatchObject({ refusal: null, sender: { before: 1n, after: 0n }, recipient: { before: 0n, after: 1n }, deposit: 0n });
    expect(step).toMatchObject({ program: CORE, data: [14, 0] });
    expect(step!.accounts.slice(0, 5)).toEqual([KITE, KITES, ME, ME, LAN]);
  });

  it("cannot be sent by somebody who gave it away, or while it is locked", async () => {
    accounts[KITE] = raw(CORE, coreAsset(LAN, "Phoenix Kite"));
    expect((await plan(draft())).facts.refusal).toEqual({ kind: "balance" });
    accounts[KITE] = raw(CORE, coreAsset(ME, "Phoenix Kite"));
    trial = { err: { InstructionError: [2, { Custom: 26 }] } };
    expect((await plan(draft())).facts.refusal).toEqual({ kind: "locked" });
  });

  it("does not arrive when the trial says so", async () => {
    accounts[KITE] = raw(CORE, coreAsset(ME, "Phoenix Kite"));
    trial = { accounts: [raw(CORE, coreAsset(ME, "Phoenix Kite"))] };
    expect((await plan(draft())).findings).toContain("nothing-arrives");
  });
});

describe("a compressed NFT", () => {
  const NUMBER = 5;
  const DEPTH = 14;
  const CANOPY = 11;
  /** Any 32 bytes, written like an address. */
  const line = (byte: number) => getAddressDecoder().decode(new Uint8Array(32).fill(byte));
  let compressed: SolanaAddress;

  /** The first bytes of a tree, and the room that it has in total. */
  const tree = (program: string, depth: number, canopy: number) => {
    const changes = 64;
    const head = Buffer.concat([Buffer.from([1, 0]), Buffer.from(getU32Encoder().encode(changes)), Buffer.from(getU32Encoder().encode(depth)), Buffer.alloc(46)]);
    const space = 56 + 24 + (changes + 1) * (40 + 32 * depth) + 32 * (2 ** (canopy + 1) - 2);
    return { ...raw(program as SolanaAddress, head), space };
  };
  const listed = (owner: SolanaAddress, more: object = {}, depth = DEPTH) => {
    asset = {
      ownership: { owner, delegate: null },
      compression: { tree: TREE, leaf_id: NUMBER, data_hash: line(1), creator_hash: line(2), ...more },
      grouping: [{ group_key: "collection", group_value: KITES }],
    };
    proof = { root: line(3), proof: Array.from({ length: depth }, (_, index) => line(100 + index)), node_index: 2 ** depth + NUMBER };
  };
  const [number, place] = [Array.from(getU64Encoder().encode(NUMBER)), Array.from(getU32Encoder().encode(NUMBER))];
  const bytes = (byte: number) => new Array(32).fill(byte);

  beforeEach(async () => {
    compressed = await findCompressed(TREE, BigInt(NUMBER));
    accounts[TREE] = tree(TREES.first, DEPTH, CANOPY);
    listed(ME);
  });

  it("moves with the way up its tree, without the part that the tree knows", async () => {
    const { facts, step } = await plan(draft(compressed));
    expect(facts).toMatchObject({ refusal: null, sender: { before: 1n, after: 0n }, recipient: { before: 0n, after: 1n }, deposit: 0n });
    expect(step!.program).toBe(BUBBLEGUM);
    expect(step!.accounts.slice(1, 5)).toEqual([ME, ME, LAN, TREE]);
    expect(step!.accounts.slice(8)).toEqual([line(100), line(101), line(102)]);
    expect(step!.data).toEqual([163, 52, 200, 231, 140, 3, 69, 186, ...bytes(3), ...bytes(1), ...bytes(2), ...number, ...place]);
  });

  it("moves in its own way when the tree is of the second version", async () => {
    accounts[TREE] = tree(TREES.second, DEPTH, CANOPY);
    listed(ME, { asset_data_hash: line(4), flags: 0 });
    const { step } = await plan(draft(compressed));
    expect(step!.accounts.slice(1, 8)).toEqual([ME, BUBBLEGUM, ME, ME, LAN, TREE, KITES]);
    expect(step!.data).toEqual([119, 40, 6, 235, 234, 221, 248, 49, ...bytes(3), ...bytes(1), ...bytes(2), 1, ...bytes(4), 1, 0, ...number, ...place]);
  });

  it("stays when the proof is old, or it belongs to somebody else by now", async () => {
    trial = { err: { InstructionError: [2, { Custom: 6001 }] } };
    expect((await plan(draft(compressed))).facts.refusal).toEqual({ kind: "old-proof" });
    listed(LAN);
    expect((await plan(draft(compressed))).facts.refusal).toEqual({ kind: "balance" });
  });

  it("stays when the way up is longer than a transaction", async () => {
    const depth = 30;
    accounts[TREE] = tree(TREES.first, depth, 0);
    listed(ME, {}, depth);
    const { facts, step } = await plan(draft(compressed));
    expect(facts.refusal).toEqual({ kind: "too-large" });
    expect(step).toBeUndefined();
  });

  it("is not believed when the service describes another one", async () => {
    listed(ME, { leaf_id: NUMBER + 1 });
    await expect(plan(draft(compressed))).rejects.toThrow("does not know this NFT");
  });
});

describe("what Metaplex keeps about an NFT", () => {
  it("is read from its page, but a collection only counts if it agreed", () => {
    const page = { name: "Phoenix Kite", symbol: "KITE", page: "https://kites.example.com/1", kind: 4, rules: RULES };
    expect(readMetadata(metaplexPage({ ...page, collection: { address: KITES, isAgreed: true } }))).toEqual({ ...page, collection: KITES });
    expect(readMetadata(metaplexPage({ ...page, collection: { address: KITES, isAgreed: false } }))!.collection).toBeNull();
  });

  it("can be old, and end early", () => {
    const old = metaplexPage({ name: "Phoenix Kite" }).subarray(0, 65 + 36 + 14 + 204 + 2);
    expect(readMetadata(old)).toMatchObject({ name: "Phoenix Kite", kind: null, collection: null, rules: null });
  });

  it("is nothing when it is something else", () => {
    for (const bytes of [new Uint8Array(), new Uint8Array([4]), new Uint8Array(400).fill(255), new Uint8Array(getAddressEncoder().encode(ME))]) {
      expect([readMetadata(bytes), readCoreAsset(bytes), readCoreCollection(bytes)]).toEqual([null, null, null]);
    }
    expect(readCoreAsset(coreAsset(ME, "Phoenix Kite", KITES, "https://kites.example.com/1"))).toEqual({ owner: ME, name: "Phoenix Kite", page: "https://kites.example.com/1", collection: KITES });
    expect(readCoreCollection(coreCollection("Kites"))).toEqual({ name: "Kites" });
  });
});
