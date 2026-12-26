import { type Address, parseEther, parseUnits } from "viem";
import { describe, expect, it } from "vitest";
import { type Finding, judge, type TransferFacts, whatGotWorse } from "@/wallet/check";
import type { Token } from "@/wallet/token";
import type { TransferDraft } from "@/wallet/transfer";

const me: Address = "0x82c42AAf30665C64470129f8c6b2e90E52E4a603";
const mai: Address = "0x9f91DA9b434813122606F5E8961296a80622dA61";
const notMai: Address = "0x9f91C721a4400Ac4C0096d506E352580da33dA61";
const known = [{ name: "Mai", address: mai }];

const usdc: Token = {
  chainId: 8453,
  address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
  symbol: "USDC",
  name: "USD Coin",
  decimals: 6,
  balance: parseUnits("1000", 6),
  price: 1, logo: null,
};
const eth: Token = { ...usdc, address: null, symbol: "ETH", name: "Ether", decimals: 18, balance: parseEther("1") };
const amount = parseUnits("100", 6);

const draft = (change: Partial<TransferDraft> = {}): TransferDraft => ({ from: me, to: mai, token: usdc, amount, ...change });
const facts = (change: Partial<TransferFacts> = {}): TransferFacts => ({
  refusal: null,
  source: "tried",
  sender: { before: usdc.balance, after: usdc.balance - amount },
  recipient: { before: 0n, after: amount, isContract: false, isUsed: true },
  fee: parseEther("0.0001"),
  coins: parseEther("0.5"),
  ...change,
});
const levels = (findings: Finding[]) => findings.map(({ id, level }) => `${level}: ${id}`);

describe("judge", () => {
  it("has nothing to say about an ordinary transfer", () => {
    expect(judge(draft(), facts(), known)).toEqual([]);
  });

  it("stops what cannot work or cannot be undone", () => {
    const stopped = (change: Partial<TransferDraft>, factChange: Partial<TransferFacts> = {}) =>
      levels(judge(draft(change), facts(factChange), known));

    expect(stopped({}, { refusal: { kind: "paused" } })).toEqual(["stop: refused"]);
    expect(stopped({}, { coins: 0n })).toEqual(["stop: no-money-for-fee"]);
    expect(stopped({}, { recipient: { before: 5n, after: 5n, isContract: false, isUsed: true } })).toEqual([
      "stop: nothing-arrives",
    ]);
    expect(stopped({ to: "0x000000000000000000000000000000000000dEaD" })).toEqual(["stop: nobody-there"]);
    expect(stopped({ to: usdc.address! })).toEqual(["stop: token-contract"]);
  });

  it("asks about an address that only looks familiar", () => {
    const [finding] = judge(draft({ to: notMai }), facts(), known);
    expect(finding).toEqual({ id: "look-alike", level: "confirm", known: known[0] });
  });

  it("asks when a token keeps a part for itself", () => {
    const arrives = parseUnits("95", 6);
    const result = judge(draft(), facts({ recipient: { before: 7n, after: 7n + arrives, isContract: false, isUsed: true } }), known);
    expect(result).toEqual([{ id: "less-arrives", level: "confirm", arrives }]);
  });

  it("is stricter about tokens sent to a contract it does not know", () => {
    const contract = facts({ recipient: { before: 0n, after: amount, isContract: true, isUsed: true } });
    expect(levels(judge(draft({ to: notMai }), contract, []))).toEqual(["confirm: contract"]);
    expect(levels(judge(draft(), contract, known))).toEqual(["note: contract"]);
  });

  it("counts the amount and the fee together when ETH itself is sent", () => {
    const sendEth = draft({ token: eth, amount: parseEther("0.9") });
    const outcome = { sender: { before: 0n, after: 0n }, recipient: { before: 0n, after: parseEther("0.9"), isContract: false, isUsed: true } };
    const missing = judge(sendEth, facts({ ...outcome, coins: parseEther("0.9") }), known);
    expect(missing).toEqual([{ id: "no-money-for-fee", level: "stop", missing: parseEther("0.0001") }]);
    expect(levels(judge(sendEth, facts({ ...outcome, coins: parseEther("0.90015") }), known))).toEqual(["note: no-coins-left"]);
    expect(judge(sendEth, facts({ ...outcome, coins: parseEther("1") }), known)).toEqual([]);
  });

  it("does not treat a transfer to yourself as money that got lost", () => {
    const same = { before: usdc.balance, after: usdc.balance };
    const result = judge(draft({ to: me }), facts({ sender: same, recipient: { ...same, isContract: false, isUsed: true } }), known);
    expect(levels(result)).toEqual(["note: yourself"]);
  });

  it("puts the most serious finding first", () => {
    const result = judge(
      draft({ to: notMai }),
      facts({ coins: 0n, source: "worked-out", recipient: { before: 0n, after: amount, isContract: false, isUsed: false } }),
      known,
    );
    expect(levels(result)).toEqual([
      "stop: no-money-for-fee",
      "confirm: look-alike",
      "note: worked-out",
      "note: unused-address",
    ]);
  });
});

describe("whatGotWorse", () => {
  const look = (change: Partial<TransferFacts> = {}) => {
    const latest = facts(change);
    return { facts: latest, findings: judge(draft(), latest, known) };
  };
  const arriving = (value: bigint) => ({ recipient: { before: 0n, after: value, isContract: false, isUsed: true } });

  it("ignores what always moves a little", () => {
    expect(whatGotWorse(look(), look({ fee: parseEther("0.00014"), coins: parseEther("0.4") }))).toEqual([]);
    expect(whatGotWorse(look(), look({ fee: parseEther("0.00001") }))).toEqual([]);
  });

  it("speaks up when the result is worse than the one on screen", () => {
    expect(whatGotWorse(look(), look({ refusal: { kind: "paused" } }))).toEqual(["new-warning"]);
    expect(whatGotWorse(look(), look({ fee: parseEther("0.0002") }))).toEqual(["higher-fee"]);
    const tollRaised = whatGotWorse(look(arriving(parseUnits("95", 6))), look(arriving(parseUnits("50", 6))));
    expect(tollRaised).toEqual(["less-arrives"]);
  });

  it("does not repeat a warning that the person already agreed to", () => {
    const toll = arriving(parseUnits("95", 6));
    expect(whatGotWorse(look(toll), look(toll))).toEqual([]);
  });
});
