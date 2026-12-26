import { decodeFunctionData, erc20Abi } from "viem";
import { afterEach, describe, expect, it, vi } from "vitest";
import { addSent, changeSent, readAddresses, readSent, requestOf, saveAddress, type SentTransfer } from "@/wallet/sent";
import { createSavedStore } from "@/wallet/store";

const sent: SentTransfer = {
  id: `0x${"11".repeat(32)}`,
  hash: `0x${"11".repeat(32)}`,
  status: "pending",
  sentAt: 1,
  from: "0x82c42AAf30665C64470129f8c6b2e90E52E4a603",
  to: "0x9f91DA9b434813122606F5E8961296a80622dA61",
  amount: "250000000",
  token: { chainId: 8453, address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", symbol: "USDC", decimals: 6, logo: null },
};

it("rebuilds the signed transaction from what was saved", () => {
  const { to, value, data } = requestOf(JSON.parse(JSON.stringify(sent)));
  expect(to).toBe(sent.token.address);
  expect(value).toBe(0n);
  expect(decodeFunctionData({ abi: erc20Abi, data: data! })).toEqual({
    functionName: "transfer",
    args: [sent.to, 250_000_000n],
  });
  expect(requestOf({ ...sent, token: { ...sent.token, address: null } })).toMatchObject({ to: sent.to, value: 250_000_000n });
});

it("keeps the newest transfers and changes only the right one", () => {
  const other = { ...sent, id: `0x${"22".repeat(32)}` as const };
  const list = changeSent(sent.id, { status: "confirmed" })(addSent(other)([sent]));
  expect(list.map(({ id, status }) => [id, status])).toEqual([
    [other.id, "pending"],
    [sent.id, "confirmed"],
  ]);
  const many = Array.from({ length: 50 }, () => sent);
  expect(addSent(other)(many)).toHaveLength(50);
});

it("replaces the name of an address that is saved twice", () => {
  const list = [{ name: "Mai", address: sent.to }].map((entry) => entry);
  expect(saveAddress({ name: "Mai Tran", address: sent.to })(list)).toEqual([{ name: "Mai Tran", address: sent.to }]);
});

describe("what comes out of storage", () => {
  it("is used only when it is complete", () => {
    expect(readSent([sent, null, 7, { ...sent, amount: "1.5" }, { ...sent, token: { ...sent.token, chainId: 5 } }, { ...sent, hash: "0x1" }])).toEqual([sent]);
    expect(readSent({ not: "a list" })).toEqual([]);
    expect(readAddresses([{ name: "Mai", address: sent.to.toLowerCase() }, { name: "Mai" }, { name: 1, address: sent.to }])).toEqual([
      { name: "Mai", address: sent.to },
    ]);
  });

  afterEach(() => vi.unstubAllGlobals());

  it("cannot break the app", () => {
    vi.stubGlobal("window", { addEventListener() {}, removeEventListener() {} });
    vi.stubGlobal("localStorage", { getItem: () => "{ damaged", setItem: () => { throw new Error("full"); } });
    const store = createSavedStore("key", ["start"], (json) => json as string[]);
    expect(store.get()).toEqual(["start"]);
    store.set((list) => [...list, "next"]);
    expect(store.get()).toEqual(["start", "next"]);
  });
});
