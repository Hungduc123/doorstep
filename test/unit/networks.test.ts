import { describe, expect, it } from "vitest";
import { canSendOn, coinOf, explorerPage, families, isSolana, isTestNetwork, networks, readNetworkId } from "@/wallet/networks";
import { isShown, pickedNetwork, readNetworkChoice, showNetworks, shownNetworks, TEST_NETWORKS } from "@/wallet/shown";

const MAIN = [1, 8453, 42161, 10, 137, 4663, "solana"];

describe("the networks", () => {
  it("are pairs of a main network and its own test network", () => {
    expect(families.map(({ main, test }) => [main.id, test.id])).toEqual([
      [1, 11155111],
      [8453, 84532],
      [42161, 421614],
      [10, 11155420],
      [137, 80002],
      [4663, 46630],
      ["solana", "solana-devnet"],
    ]);
    for (const { main, test } of families) {
      expect([isTestNetwork(main.id), isTestNetwork(test.id)]).toEqual([false, true]);
      expect(coinOf(test.id).symbol).toBe(coinOf(main.id).symbol);
      expect(isSolana(main.id)).toBe(isSolana(test.id));
    }
  });

  it("have a name in the address bar", () => {
    for (const { id } of networks) expect(readNetworkId(String(id))).toBe(id);
    for (const text of ["", "5", "toString", "Solana"]) expect(readNetworkId(text)).toBeNull();
  });

  it("keep real money out of reach at first", () => {
    expect(networks.filter(({ id }) => canSendOn(id)).map(({ id }) => id)).toEqual(TEST_NETWORKS);
  });

  it("have a page to look a transaction up", () => {
    expect(explorerPage("solana", { transaction: "abc" })).toEqual({ name: "Solscan", url: "https://solscan.io/tx/abc" });
    expect(explorerPage("solana-devnet", { transaction: "abc" }).url).toBe("https://solscan.io/tx/abc?cluster=devnet");
    for (const { id } of networks) expect(explorerPage(id, { transaction: "abc" }).url).toMatch(/^https:\/\/[^/]+\/tx\/abc/);
  });
});

describe("what is shown", () => {
  it("is every main network and no test network, until somebody changes it", () => {
    expect(shownNetworks({})).toEqual(MAIN);
  });

  it("can be changed one by one, or all test networks together", () => {
    const some = showNetworks([84532], true)(showNetworks([137, "solana"], false)({}));
    expect(shownNetworks(some)).toEqual([1, 8453, 42161, 10, 4663, 84532]);
    const more = showNetworks(TEST_NETWORKS, true)(some);
    expect(TEST_NETWORKS.every((id) => isShown(id, more))).toBe(true);
    expect(isShown(137, more)).toBe(false);
  });

  it("only remembers what differs, so that new networks show up by themselves", () => {
    const off = showNetworks([1], false)({});
    expect(off).toEqual({ 1: false });
    expect(showNetworks([1], true)(off)).toEqual({});
    expect(showNetworks([84532], false)(showNetworks([84532], true)({}))).toEqual({});
  });

  it("survives whatever is in the browser's storage", () => {
    expect(readNetworkChoice({ 84532: true, solana: false, 5: true, 1: "no" })).toEqual({ 84532: true, solana: false });
    for (const nonsense of [null, 7, "all", []]) expect(readNetworkChoice(nonsense)).toEqual({});
    expect(pickedNetwork.get()).toBeNull();
  });
});
