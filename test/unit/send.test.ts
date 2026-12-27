import { type Address, type Hash, ResourceUnavailableRpcError, UserRejectedRequestError } from "viem";
import { describe, expect, it, vi } from "vitest";
import { judge, type TransferFacts } from "@/wallet/check";
import { NotAccepted, type SendStage, sendTransfer } from "@/wallet/send";
import type { Wallet } from "@/wallet/source";
import type { TransferDraft } from "@/wallet/transfer";

const HASH: Hash = `0x${"ab".repeat(32)}`;
const draft: TransferDraft = {
  from: "0x82c42AAf30665C64470129f8c6b2e90E52E4a603",
  to: "0x9f91DA9b434813122606F5E8961296a80622dA61",
  amount: 100n,
  token: {
    chainId: 84532,
    address: "0x036CbD53842c5426634e7929541eC2318f3dCF7e" as Address,
    symbol: "USDC",
    name: "USD Coin",
    decimals: 6,
    balance: 1_000n,
    price: null, logo: null,
  },
};
const good: TransferFacts = {
  refusal: null,
  source: "tried",
  sender: { before: 1_000n, after: 900n },
  recipient: { before: 0n, after: 100n, isContract: false, isUsed: true },
  fee: 10n,
  coins: 1_000n,
};

async function send(change: Partial<Wallet>, shown = good, signal?: AbortSignal) {
  const stages: SendStage[] = [];
  const onSent = vi.fn();
  const sign = vi.fn(change.sign ?? (async () => ({ hash: HASH })));
  const switchTo = vi.fn(change.switchTo ?? (async () => {}));
  const wallet = { readFacts: async () => good, ...change, sign, switchTo } as unknown as Wallet;
  await sendTransfer({
    wallet,
    draft,
    shown: { facts: shown, findings: judge(draft, shown, []) },
    known: [],
    signal,
    onStage: (stage) => stages.push(stage),
    onSent,
  });
  return { stages: stages.map(({ at }) => at), last: stages.at(-1)!, sign, switchTo, onSent };
}

describe("sendTransfer", () => {
  it("checks, switches, signs, and hands over exactly the checked draft", async () => {
    const { stages, last, sign, switchTo, onSent } = await send({});
    expect(stages).toEqual(["checking", "switching", "signing", "sent"]);
    expect(last).toEqual({ at: "sent", id: HASH });
    expect(switchTo).toHaveBeenCalledWith(84532);
    expect(sign).toHaveBeenCalledWith(draft);
    expect(onSent).toHaveBeenCalledWith({ hash: HASH });
  });

  it("does not open the wallet when the result got worse", async () => {
    const { last, sign } = await send({ readFacts: async () => ({ ...good, refusal: { kind: "paused" } }) });
    expect(last).toMatchObject({ at: "changed", changes: ["new-warning"] });
    expect(sign).not.toHaveBeenCalled();
  });

  it("does not open the wallet for a transfer that cannot work, even if that was already on screen", async () => {
    const paused: TransferFacts = { ...good, refusal: { kind: "paused" } };
    const { last, sign } = await send({ readFacts: async () => paused }, paused);
    expect(last.at).toBe("changed");
    expect(sign).not.toHaveBeenCalled();
  });

  it("does not open the wallet when the form changed during the check", async () => {
    const form = new AbortController();
    const readFacts = async () => {
      form.abort();
      return good;
    };
    const { stages, sign, switchTo } = await send({ readFacts }, good, form.signal);
    expect(stages).toEqual(["checking"]);
    expect(switchTo).not.toHaveBeenCalled();
    expect(sign).not.toHaveBeenCalled();
  });

  it("does not open the wallet when the network cannot be asked", async () => {
    const { last, sign } = await send({ readFacts: () => Promise.reject(new Error("offline")) });
    expect(last.at).toBe("problem");
    expect(sign).not.toHaveBeenCalled();
  });

  it("knows the difference between a person who declines and a wallet that breaks", async () => {
    const declined = await send({ sign: () => Promise.reject(new UserRejectedRequestError(new Error("no"))) });
    expect(declined.last).toEqual({ at: "declined" });
    expect(declined.onSent).not.toHaveBeenCalled();

    const switching = await send({ switchTo: () => Promise.reject(new UserRejectedRequestError(new Error("no"))) });
    expect(switching.last).toEqual({ at: "declined" });
    expect(switching.sign).not.toHaveBeenCalled();

    const busy = await send({ sign: () => Promise.reject(new ResourceUnavailableRpcError(new Error("pending"))) });
    expect(busy.last).toMatchObject({ at: "problem", message: expect.stringContaining("already has a request open") });

    const broken = await send({ sign: () => Promise.reject(new Error("locked")) });
    expect(broken.last).toMatchObject({ at: "problem", message: expect.stringContaining("locked") });

    const refused = await send({ sign: () => Promise.reject(new NotAccepted("Nothing was sent.")) });
    expect(refused.last).toEqual({ at: "problem", message: "Nothing was sent." });
    // Wallets on a phone answer with a plain object.
    const phone = await send({ sign: () => Promise.reject({ code: -32000, message: "This account is watch-only." }) });
    expect(phone.last).toEqual({ at: "problem", message: "Your wallet reported a problem: This account is watch-only." });
    expect(refused.onSent).not.toHaveBeenCalled();
  });
});
