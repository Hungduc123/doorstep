import { UserRejectedRequestError } from "viem";
import { describe, expect, it } from "vitest";
import { accountsIn, differences, readAddress } from "@/wallet/address";
import { judge } from "@/wallet/check";
import { type Answer, createExampleWallet, exampleAddresses, exampleCases } from "@/wallet/example";
import { readAmount } from "@/wallet/amount";
import { directionOf } from "@/wallet/history";
import { networks } from "@/wallet/networks";
import { contractAsToken, movedNft, nftKey } from "@/wallet/nft";
import { sentTransfer } from "@/wallet/sent";
import { shownNetworks } from "@/wallet/shown";
import { tokenKey } from "@/wallet/token";
import type { TransferDraft } from "@/wallet/transfer";

const wallet = createExampleWallet(0);
const mine = accountsIn(wallet.accounts);
const all = networks.map(({ id }) => id);
const waiting = () => ({ signal: new AbortController().signal, onNonce: () => {} });

const draftOf = ({ token, amount, to }: (typeof exampleCases)[number]): TransferDraft => {
  const found = wallet.ready!.tokens(all).tokens.find((candidate) => tokenKey(candidate) === token)!;
  const value = readAmount(amount, found.decimals);
  if (!value.ok) throw new Error("The example has an amount that cannot be read");
  return { from: wallet.accounts.evm!, to, token: found, amount: value.value };
};

it("uses addresses with a correct checksum", () => {
  const addresses = [
    ...mine,
    ...exampleAddresses.map(({ address }) => address),
    ...exampleCases.map(({ to }) => to),
    ...wallet.ready!.tokens(all).tokens.flatMap(({ address }) => address ?? []),
    ...wallet.ready!.nfts(all).nfts.map(({ contract }) => contract),
    ...wallet.ready!.history(all).transfers.flatMap(({ from, to }) => [from, to]),
  ];
  for (const address of addresses) expect(readAddress(address)).toEqual({ ok: true, address });
});

it("shows in every example what its name promises", async () => {
  const results = await Promise.all(
    exampleCases.map(async (entry) => {
      const draft = draftOf(entry);
      const findings = judge(draft, await wallet.readFacts(draft), exampleAddresses);
      return [entry.name, ...findings.map(({ id }) => id)];
    }),
  );
  expect(results).toEqual([
    ["All is well"],
    ["An address that only looks like Mai’s", "look-alike"],
    ["A token that keeps a cut", "less-arrives"],
    ["A contract that refuses ETH", "refused", "contract"],
    ["No ETH to pay the fee", "no-money-for-fee"],
  ]);
});

it("has a look-alike that matches at both ends and nowhere near the middle", () => {
  const differs = differences(exampleCases[0].to, exampleCases[1].to);
  expect(differs.slice(0, 4).concat(differs.slice(-4))).not.toContain(true);
  expect(differs.filter(Boolean).length).toBeGreaterThan(25);
});

it("only shows what is on the networks that somebody looks at", () => {
  const { tokens, nfts, history } = wallet.ready!;
  const networksIn = (ids: typeof all) => [
    ...new Set([
      ...tokens(ids).tokens.map(({ chainId }) => chainId),
      ...nfts(ids).nfts.map(({ chainId }) => chainId),
      ...history(ids).transfers.map(({ token }) => token.chainId),
    ]),
  ];
  expect(networksIn(["solana"])).toEqual(["solana"]);
  expect(networksIn([84532])).toEqual([84532]);
  expect(networksIn(shownNetworks({}))).not.toContain(84532);
  expect(networksIn([])).toEqual([]);
});

it("has a past that explains every NFT on the wall", () => {
  const { nfts } = wallet.ready!.nfts(all);
  expect(nfts).toHaveLength(10);
  for (const nft of nfts) {
    const { transfers } = wallet.ready!.nftHistory(nft);
    const left = transfers.reduce((sum, transfer) => sum + (directionOf(transfer, mine) === "sent" ? -transfer.amount : transfer.amount), 0n);
    expect(String(left), nft.name).toBe(nft.balance);
  }
});

it("takes an NFT off the wall once it is delivered", async () => {
  const example = createExampleWallet(0);
  const find = (name: string) => example.ready!.nfts(all).nfts.find((nft) => nft.name === name);
  const give = async (name: string, amount: bigint) => {
    const nft = find(name)!;
    const draft: TransferDraft = { from: example.accounts.evm!, to: exampleCases[0].to, token: contractAsToken(nft), amount, nft: movedNft(nft) };
    const facts = await example.readFacts(draft);
    const signing = example.sign(draft);
    example.answer("approve");
    const sent = sentTransfer(draft, await signing, 0);
    await example.waitForLanding(sent, waiting());
    return { facts, key: nftKey(nft) };
  };
  expect((await give("Round Lantern", 1n)).facts).toMatchObject({ sender: { before: 1n, after: 0n }, recipient: { before: 0n, after: 1n } });
  expect(find("Round Lantern")).toBeUndefined();
  await give("Cà phê sữa đá", 2n);
  expect(find("Cà phê sữa đá")!.balance).toBe("1");
});

describe("sending", () => {
  const send = async (answer: Answer) => {
    const example = createExampleWallet(0);
    const draft = draftOf(exampleCases[0]);
    const signing = example.sign(draft);
    expect(example.request.get()).toEqual(draft);
    example.answer(answer);
    const signed = await signing;
    const landing = await example.waitForLanding(sentTransfer(draft, signed, 0), waiting());
    const usdc = example.ready!.tokens(all).tokens.find((token) => tokenKey(token) === tokenKey(draft.token))!;
    return { hash: signed.hash, landing, balance: usdc.balance };
  };

  it("moves the money only when the transfer lands", async () => {
    expect(await send("approve")).toMatchObject({ landing: { status: "confirmed" }, balance: 1_000_000_000n });
    expect(await send("fail")).toMatchObject({ landing: { status: "failed" }, balance: 1_250_000_000n });
    expect(await send("cancel")).toMatchObject({ landing: { status: "cancelled" }, balance: 1_250_000_000n });
    expect(await send("expire")).toMatchObject({ landing: { status: "expired" }, balance: 1_250_000_000n });
  });

  it("gives a sped-up transfer a new hash", async () => {
    const { hash, landing, balance } = await send("speed-up");
    expect(landing.status).toBe("confirmed");
    expect(landing.hash).not.toBe(hash);
    expect(balance).toBe(1_000_000_000n);
  });

  it("declines the way a real wallet does", async () => {
    await expect(send("decline")).rejects.toBeInstanceOf(UserRejectedRequestError);
  });
});

