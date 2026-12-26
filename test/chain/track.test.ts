import { type Address, createPublicClient, custom, encodeFunctionData, erc20Abi, type Hash, http, parseEther, parseGwei, type PublicClient } from "viem";
import { baseSepolia } from "viem/chains";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { findNonce, type SentRequest, waitForLanding } from "@/wallet/track";
import { type Chain, people, startChain } from "../support/chain";
import { testUSD } from "../support/contracts";

const { alice, bob } = people;
let chain: Chain;
let usdc: Address;
/** What the app uses. It does not share anything with the wallet's own client. */
let client: PublicClient;

beforeAll(async () => {
  chain = await startChain(8612);
  usdc = await chain.deploy(testUSD);
  await chain.write(usdc, "mint", [alice, 1_000n]);
  await chain.client.setAutomine(false);
});
beforeEach(() => {
  client = createPublicClient({
    chain: { ...baseSepolia, contracts: undefined },
    transport: http(chain.url),
    pollingInterval: 50,
    cacheTime: 0,
  }) as PublicClient;
});
afterAll(() => chain?.stop());

type Fees = { nonce?: number; maxFeePerGas?: bigint; maxPriorityFeePerGas?: bigint };
const transfer = (amount: bigint) => ({
  to: usdc,
  value: 0n,
  data: encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [bob, amount] }),
});
const send = (request: { to: Address; value: bigint; data?: Hash }, fees: Fees = {}) =>
  chain.client.sendTransaction({ account: alice, gas: 200_000n, ...request, ...fees });
const higher = { maxFeePerGas: parseGwei("50"), maxPriorityFeePerGas: parseGwei("40") };
const mine = () => chain.client.mine({ blocks: 1 });

/** Sends a transfer and leaves it waiting for a block. */
async function pending(amount = 1n): Promise<SentRequest & { nonce: number }> {
  const hash = await send(transfer(amount));
  const { nonce } = await client.getTransaction({ hash });
  return { hash, from: alice, nonce, ...transfer(amount) };
}

/** Starts to wait and gives the app time to look at the waiting transaction first. */
async function watch(sent: SentRequest) {
  const landing = waitForLanding(client, sent);
  await new Promise((resolve) => setTimeout(resolve, 300));
  return landing.then((result) => result);
}

it("reports a transfer that arrives", async () => {
  const sent = await pending();
  const [landing] = await Promise.all([watch(sent), new Promise((resolve) => setTimeout(resolve, 400)).then(mine)]);
  expect(landing).toEqual({ status: "confirmed", hash: sent.hash });
});

it("reports a transfer that fails in the block", async () => {
  const sent = await pending(5_000n);
  await mine();
  expect(await waitForLanding(client, sent)).toEqual({ status: "failed", hash: sent.hash });
});

it("follows a transfer that was sped up in the wallet", async () => {
  const sent = await pending();
  const landing = watch({ ...sent, nonce: undefined });
  await new Promise((resolve) => setTimeout(resolve, 200));
  const faster = await send(transfer(1n), { nonce: sent.nonce, ...higher });
  await mine();
  expect(await landing).toEqual({ status: "confirmed", hash: faster });
});

it("knows that a transfer was cancelled", async () => {
  const sent = await pending();
  const landing = watch(sent);
  await new Promise((resolve) => setTimeout(resolve, 200));
  const nothing = await send({ to: alice, value: 0n }, { nonce: sent.nonce, ...higher });
  await mine();
  expect(await landing).toEqual({ status: "cancelled", hash: nothing });
});

it("knows that something else took its place", async () => {
  const sent = await pending();
  const landing = watch(sent);
  await new Promise((resolve) => setTimeout(resolve, 200));
  const other = await send({ to: bob, value: parseEther("1") }, { nonce: sent.nonce, ...higher });
  await mine();
  expect(await landing).toEqual({ status: "replaced", hash: other });
});

it("finds out what happened while the page was closed", async () => {
  const sent = await pending();
  const faster = await send(transfer(1n), { nonce: sent.nonce, ...higher });
  await mine();
  await mine();
  expect(await waitForLanding(client, sent)).toEqual({ status: "confirmed", hash: faster });
});

it("keeps looking after the connection dropped", async () => {
  const sent = await pending();
  let dropped = 0;
  const shaky = createPublicClient({
    chain: { ...baseSepolia, contracts: undefined },
    transport: custom({
      async request({ method, params }) {
        if (method !== "eth_blockNumber" && dropped < 6 && ++dropped) throw new Error("connection reset");
        return client.request({ method, params } as never);
      },
    }, { retryCount: 0 }),
    pollingInterval: 50,
    cacheTime: 0,
  }) as PublicClient;
  const landing = waitForLanding(shaky, sent);
  await new Promise((resolve) => setTimeout(resolve, 400));
  await mine();
  expect(await landing).toEqual({ status: "confirmed", hash: sent.hash });
  expect(dropped).toBe(6);
});

it("stops waiting when it is told to", async () => {
  const sent = await pending();
  const controller = new AbortController();
  const landing = waitForLanding(client, sent, controller.signal);
  controller.abort();
  await expect(landing).rejects.toThrow();
  await mine();
});

it("reads the nonce that the wallet picked", async () => {
  const sent = await pending();
  expect(await findNonce(client, sent.hash, new AbortController().signal)).toBe(sent.nonce);
  await mine();
});
