import { type Address, createPublicClient, custom, encodeFunctionData, erc20Abi, http, parseEther, type PublicClient, parseUnits } from "viem";
import { baseSepolia } from "viem/chains";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { judge } from "@/wallet/check";
import { readFacts } from "@/wallet/facts";
import type { Token } from "@/wallet/token";
import type { MovedNft } from "@/wallet/nft";
import { toRequest, type TransferDraft } from "@/wallet/transfer";
import { type Chain, people, startChain } from "../support/chain";
import { stubborn, testCoffees, testLanterns, testLiar, testSilent, testToll, testUSD, testVault, testWrapper } from "../support/contracts";

const { alice, bob } = people;
const usd = (amount: string) => parseUnits(amount, 6);

let chain: Chain;
let client: PublicClient;
/** The same network, but without eth_simulateV1, like some providers. */
let plainClient: PublicClient;
let usdc: Address, toll: Address, silent: Address, liar: Address, silentWrapper: Address, stubbornContract: Address;
let lanterns: Address, coffees: Address, vault: Address;

beforeAll(async () => {
  chain = await startChain(8611);
  const plainChain = { ...baseSepolia, contracts: undefined };
  client = createPublicClient({ chain: plainChain, transport: http(chain.url) }) as PublicClient;
  plainClient = createPublicClient({
    chain: plainChain,
    transport: custom({
      request: ({ method, params }) => {
        if (method === "eth_simulateV1") throw Object.assign(new Error("the method does not exist"), { code: -32601 });
        return client.request({ method, params } as never);
      },
    }),
  }) as PublicClient;

  usdc = await chain.deploy(testUSD);
  toll = await chain.deploy(testToll);
  silent = await chain.deploy(testSilent);
  liar = await chain.deploy(testLiar);
  silentWrapper = await chain.deploy(testWrapper);
  stubbornContract = await chain.deploy(stubborn);
  lanterns = await chain.deploy(testLanterns);
  coffees = await chain.deploy(testCoffees);
  vault = await chain.deploy(testVault);
  for (const id of [1n, 2n, 3n]) await chain.write(lanterns, "mint", [alice, id], testLanterns.abi);
  await chain.write(lanterns, "mint", [bob, 4n], testLanterns.abi);
  await chain.write(lanterns, "bind", [3n], testLanterns.abi);
  await chain.write(coffees, "mint", [alice, 1n, 3n], testCoffees.abi);
  await chain.write(usdc, "mint", [alice, usd("1000")]);
  await chain.write(silent, "mint", [alice, usd("1000")]);
  await chain.write(toll, "mint", [alice, parseEther("1000")]);
});
afterAll(() => chain?.stop());

const token = (address: Address | null, decimals = 6): Token => ({
  chainId: 84532,
  address,
  symbol: "TEST",
  name: "Test",
  decimals,
  balance: 0n,
  price: null, logo: null,
});
const draft = (address: Address | null, amount: bigint, to: Address = bob): TransferDraft => ({
  from: alice,
  to,
  token: token(address),
  amount,
});

const nft = (standard: MovedNft["standard"], tokenId: string): MovedNft => ({
  standard,
  tokenId,
  name: "Test",
  collection: "Tests",
  picture: null,
  isSpam: false,
});
const lantern = (tokenId: string, to: Address = bob): TransferDraft => ({
  from: alice,
  to,
  token: token(lanterns, 0),
  amount: 1n,
  nft: nft("ERC-721", tokenId),
});
const coffee = (amount: bigint, to: Address = bob): TransferDraft => ({
  from: alice,
  to,
  token: token(coffees, 0),
  amount,
  nft: nft("ERC-1155", "1"),
});

describe.each([
  ["with a trial run on the network", () => client, "tried"],
  ["without one", () => plainClient, "worked-out"],
] as const)("readFacts %s", (_name, pick, source) => {
  it("predicts a token transfer", async () => {
    const facts = await readFacts(pick(), draft(usdc, usd("250")));
    expect(facts).toMatchObject({
      source,
      refusal: null,
      sender: { before: usd("1000"), after: usd("750") },
      recipient: { before: 0n, after: usd("250"), isContract: false, isUsed: false },
      coins: parseEther("10000"),
    });
    expect(facts.fee).toBeGreaterThan(0n);
    expect(facts.fee).toBeLessThan(parseEther("0.001"));
  });

  it("predicts a transfer of ETH", async () => {
    const facts = await readFacts(pick(), draft(null, parseEther("1")));
    expect(facts).toMatchObject({
      source,
      refusal: null,
      sender: { before: parseEther("10000"), after: parseEther("9999") },
      recipient: { before: parseEther("10000"), after: parseEther("10001"), isUsed: true },
    });
  });

  it("copes with a token that returns nothing", async () => {
    const facts = await readFacts(pick(), draft(silent, usd("10")));
    expect(facts).toMatchObject({ refusal: null, recipient: { before: 0n, after: usd("10") } });
  });

  it("explains why a transfer would fail", async () => {
    const tooMuch = await readFacts(pick(), draft(usdc, usd("1001")));
    expect(tooMuch.refusal).toEqual({ kind: "balance", words: "ERC20: transfer amount exceeds balance" });
    expect(tooMuch.sender).toEqual({ before: usd("1000"), after: usd("1000") });

    await chain.write(usdc, "setPaused", [true]);
    expect((await readFacts(pick(), draft(usdc, 1n))).refusal).toEqual({ kind: "paused", words: "Pausable: paused" });
    await chain.write(usdc, "setPaused", [false]);

    await chain.write(usdc, "setBlacklisted", [bob, true]);
    expect((await readFacts(pick(), draft(usdc, 1n))).refusal).toMatchObject({ kind: "blocked" });
    await chain.write(usdc, "setBlacklisted", [bob, false]);
  });

  it("works out a reason when the contract gives none", async () => {
    const facts = await readFacts(pick(), draft(silentWrapper, parseEther("1")));
    expect(facts.refusal).toEqual({ kind: "balance" });
  });

  it("notices a contract that refuses ETH", async () => {
    const facts = await readFacts(pick(), draft(null, 1n, stubbornContract));
    expect(facts).toMatchObject({ refusal: { kind: "no-reason" }, recipient: { isContract: true } });
  });

  it("notices when there is not enough ETH", async () => {
    const facts = await readFacts(pick(), draft(null, parseEther("20000")));
    expect(facts.refusal).toMatchObject({ kind: "balance" });
  });
});

describe.each([
  ["with a trial run on the network", () => client, "tried"],
  ["without one", () => plainClient, "worked-out"],
] as const)("readFacts of an NFT %s", (_name, pick, source) => {
  it("follows this one, not the number of them from the same collection", async () => {
    const facts = await readFacts(pick(), lantern("1"));
    expect(facts).toMatchObject({
      source,
      refusal: null,
      sender: { before: 1n, after: 0n },
      recipient: { before: 0n, after: 1n, isContract: false },
    });
    expect(facts.fee).toBeGreaterThan(0n);
  });

  it("counts the ones that there are many of", async () => {
    expect(await readFacts(pick(), coffee(2n))).toMatchObject({
      refusal: null,
      sender: { before: 3n, after: 1n },
      recipient: { before: 0n, after: 2n },
    });
    expect((await readFacts(pick(), coffee(4n))).refusal).toEqual({ kind: "balance" });
  });

  it("notices when it belongs to somebody else by now, or to nobody", async () => {
    for (const id of ["4", "99"]) {
      const facts = await readFacts(pick(), lantern(id));
      expect(facts).toMatchObject({ refusal: { kind: "balance" }, sender: { before: 0n, after: 0n } });
    }
  });

  it("notices a contract that would not take it", async () => {
    for (const draft of [lantern("1", stubbornContract), coffee(1n, stubbornContract)]) {
      expect(await readFacts(pick(), draft)).toMatchObject({ refusal: { kind: "receiver" }, recipient: { isContract: true } });
    }
  });

  it("asks before it goes into a contract that does take it", async () => {
    for (const draft of [lantern("1", vault), coffee(1n, vault)]) {
      const facts = await readFacts(pick(), draft);
      expect(facts.refusal).toBeNull();
      expect(judge(draft, facts, [])[0]).toMatchObject({ id: "contract", level: "confirm" });
    }
  });

  it("repeats why a collection does not let it go", async () => {
    expect((await readFacts(pick(), lantern("3"))).refusal).toEqual({ kind: "other", words: "Lanterns: this one stays with you" });
  });
});

describe("only a trial run can show", () => {
  it("that a token keeps a part for itself", async () => {
    const sending = draft(toll, parseEther("100"));
    const facts = await readFacts(client, sending);
    expect(facts.recipient).toMatchObject({ before: 0n, after: parseEther("95") });
    expect(judge(sending, facts, [])[0]).toMatchObject({ id: "less-arrives", arrives: parseEther("95") });
  });

  it("that a token says yes and does nothing", async () => {
    const sending = draft(liar, parseEther("1"));
    expect(judge(sending, await readFacts(client, sending), [])[0]).toMatchObject({ id: "nothing-arrives" });
  });
});

it("matches what really happens", async () => {
  const sending = draft(usdc, usd("40"));
  const facts = await readFacts(client, sending);
  const before = await client.getBalance({ address: alice });
  const hash = await chain.client.sendTransaction({
    account: alice,
    to: usdc,
    data: encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [bob, usd("40")] }),
  });
  await chain.client.waitForTransactionReceipt({ hash });

  const balanceOf = (owner: Address) =>
    client.readContract({ address: usdc, abi: erc20Abi, functionName: "balanceOf", args: [owner] });
  expect(await balanceOf(alice)).toBe(facts.sender.after);
  expect(await balanceOf(bob)).toBe(facts.recipient.after);
  const paid = before - (await client.getBalance({ address: alice }));
  expect(paid).toBeGreaterThan(0n);
  expect(paid).toBeLessThanOrEqual(facts.fee);
});

it("sends exactly the NFT that was checked", async () => {
  for (const [draft, left, arrived] of [
    [lantern("2"), 0n, 1n],
    [coffee(2n), 1n, 2n],
  ] as const) {
    const facts = await readFacts(client, draft);
    expect([facts.sender.after, facts.recipient.after]).toEqual([left, arrived]);
    const hash = await chain.client.sendTransaction({ account: alice, ...toRequest(draft) });
    expect((await chain.client.waitForTransactionReceipt({ hash })).status).toBe("success");
  }
  const owner = await client.readContract({ address: lanterns, abi: testLanterns.abi, functionName: "ownerOf", args: [2n] });
  expect(owner).toBe(bob);
  const has = (person: Address) => client.readContract({ address: coffees, abi: testCoffees.abi, functionName: "balanceOf", args: [person, 1n] });
  expect([await has(alice), await has(bob)]).toEqual([1n, 2n]);
});

it("treats an account with a delegation as a person, not as a contract", async () => {
  const delegated: Address = "0x00000000000000000000000000000000000Fee1D";
  await chain.client.setCode({ address: delegated, bytecode: `0xef0100${usdc.slice(2)}` });
  const facts = await readFacts(client, draft(usdc, 1n, delegated));
  expect(facts.recipient.isContract).toBe(false);
});

it("does not hide a network that is down behind a warning", async () => {
  const dead = createPublicClient({ chain: baseSepolia, transport: http("http://127.0.0.1:1", { retryCount: 0 }) });
  await expect(readFacts(dead as PublicClient, draft(usdc, 1n))).rejects.toThrow();
  await expect(readFacts(dead as PublicClient, lantern("1"))).rejects.toThrow();
});
