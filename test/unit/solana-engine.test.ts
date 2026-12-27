import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import {
  type Blockhash,
  generateKeyPairSigner,
  getBase58Decoder,
  isSignature,
  type KeyPairSigner,
  partiallySignTransaction,
  type Signature,
  type Transaction,
} from "@solana/kit";
import { UserRejectedRequestError } from "viem";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { SolanaAddress } from "@/wallet/address";
import { NotAccepted } from "@/wallet/send";
import { sentTransfer } from "@/wallet/sent";
import { type SolanaSigner, solanaEngine } from "@/wallet/solana/engine";
import { toTransaction } from "@/wallet/solana/facts";
import { solanaRpc } from "@/wallet/solana/rpc";
import { waitForSolana } from "@/wallet/solana/track";
import type { TransferDraft } from "@/wallet/transfer";
import { fakeSolana, httpError, readWire, Refused, wallet } from "../support/fake-solana";

const LAN = "DNRbnb47E95rS3MxioThHTzBFyaAgpYwyFBG7YzhmSGU" as SolanaAddress;
const BLOCKHASH = "GfVcyD4kkTrj4bKc7WA9sZCin9JDbdT458zqAz2zhJgi" as Blockhash;
const LATER = "9sHcv6xwn9YkB8nxTUGKDwPwNnmqVp5oAXxU8Fdkm4J6" as Blockhash;

let me: KeyPairSigner;
let draft: TransferDraft;
beforeAll(async () => {
  me = await generateKeyPairSigner();
  const token = { chainId: "solana-devnet", address: null, symbol: "SOL", name: "Solana", decimals: 9, balance: 0n, price: null, logo: null } as const;
  draft = { from: me.address, to: LAN, token, amount: 1_000_000_000n };
});

let node: ReturnType<typeof fakeSolana>;
let signer: SolanaSigner;
beforeEach(() => {
  node = fakeSolana({
    getMultipleAccounts: () => ({ value: [wallet(5_000_000_000), wallet(1)] }),
    getRecentPrioritizationFees: () => [],
    getMinimumBalanceForRentExemption: () => 890_880,
    simulateTransaction: () => ({ value: { err: null, logs: [], accounts: null, unitsConsumed: 450 } }),
    getLatestBlockhash: () => ({ value: { blockhash: BLOCKHASH, lastValidBlockHeight: 1_150 } }),
    getBlockHeight: () => 1_010,
    getBalance: () => ({ value: 5_000_000_000 }),
    sendTransaction: () => "sent",
  });
  signer = {
    signTransaction: vi.fn(async (transaction: Transaction) => partiallySignTransaction([me.keyPair], transaction as never) as never),
    switchTo: vi.fn(async () => {}),
  };
});
const engine = () => solanaEngine(me.address, () => signer, () => node.rpc);
const sentOnes = () => node.asked.filter(({ method }) => method === "sendTransaction").map(({ params }) => params[0] as string);

describe("signing", () => {
  it("signs exactly what the check has tried, and sends it from here", async () => {
    const wallet = engine();
    await wallet.readFacts(draft);
    const tried = readWire(node.asked.find(({ method }) => method === "simulateTransaction")!.params[0]);
    const { hash, lastBlock } = await wallet.sign(draft);
    const [wire] = sentOnes();
    const sent = readWire(wire);
    expect(sent).toMatchObject({ payer: me.address, lifetime: BLOCKHASH });
    expect(sent.steps.slice(2)).toEqual(tried.steps.slice(2));
    expect(lastBlock).toBe(1_150);
    expect(hash).toBe(getBase58Decoder().decode(Buffer.from(wire, "base64").subarray(1, 65)));
    expect(node.asked.filter(({ method }) => method === "simulateTransaction")).toHaveLength(1);
  });

  it("follows the transaction that came back, if the wallet took a newer block", async () => {
    const { signTransaction } = signer;
    signer.signTransaction = () => signTransaction(toTransaction(me.address, [], { blockhash: LATER, lastValidBlockHeight: 0n }));
    expect((await engine().sign(draft)).lastBlock).toBe(1_010 + 150);
  });

  it("knows when somebody declines, whatever word the wallet has for it", async () => {
    const answers = [Object.assign(new Error("Nope"), { code: 4001 }), new Error("User rejected the request."), new Error("Transaction cancelled"), { code: 5000, message: "User rejected." }];
    for (const answer of answers) {
      signer.signTransaction = () => Promise.reject(answer);
      await expect(engine().sign(draft)).rejects.toBeInstanceOf(UserRejectedRequestError);
    }
    signer.signTransaction = () => Promise.reject(new Error("The device is locked"));
    await expect(engine().sign(draft)).rejects.toThrow("The device is locked");
    expect(sentOnes()).toEqual([]);
  });

  it("says that nothing was sent when the network does not want it", async () => {
    const refuseWith = (err: unknown) => {
      node.answers.sendTransaction = () => {
        throw new Refused(-32002, { err, logs: [], accounts: null, unitsConsumed: 0 });
      };
      return engine().sign(draft).catch((error: unknown) => error);
    };
    const [late, other] = [await refuseWith("BlockhashNotFound"), await refuseWith({ InstructionError: [2, { Custom: 1 }] })];
    expect(late).toBeInstanceOf(NotAccepted);
    expect((late as Error).message).toContain("about a minute");
    expect(other).toBeInstanceOf(NotAccepted);
    expect((other as Error).message).toContain("refused");

    node.answers.sendTransaction = () => {
      throw httpError(403);
    };
    await expect(engine().sign(draft)).rejects.toBeInstanceOf(NotAccepted);
  });

  it("keeps following it when nobody knows whether it got through", async () => {
    for (const problem of [httpError(502), new TypeError("Failed to fetch")]) {
      node.answers.sendTransaction = () => {
        throw problem;
      };
      const { hash } = await engine().sign(draft);
      expect(isSignature(hash)).toBe(true);
    }
  });

  it("does nothing with an address of the other kind", async () => {
    const wrong = { ...draft, to: "0x9f91DA9b434813122606F5E8961296a80622dA61" } as TransferDraft;
    await expect(engine().readFacts(wrong)).rejects.toThrow();
    await expect(engine().sign(wrong)).rejects.toThrow();
    await expect(engine().switchTo(1)).rejects.toThrow();
    expect(signer.signTransaction).not.toHaveBeenCalled();
    expect(node.asked).toEqual([]);
  });
});

it("leaves enough SOL for the fee, and to keep the account", async () => {
  const wallet = engine();
  expect(await wallet.readSpendable(draft.token)).toBe(5_000_000_000n - 890_880n - 100_000n);
  node.answers.getBalance = () => ({ value: 10 });
  expect(await wallet.readSpendable(draft.token)).toBe(0n);
  expect(await wallet.readSpendable({ ...draft.token, address: LAN, balance: 7n })).toBe(7n);
});

describe("following", () => {
  const HASH = getBase58Decoder().decode(new Uint8Array(64).fill(7)) as Signature;
  const follow = (statuses: unknown[], { height = 1_000, ...options }: { height?: number; lastBlock?: number; wire?: string } = {}) => {
    let round = 0;
    node.answers.getBlockHeight = () => height;
    node.answers.getSignatureStatuses = () => {
      const status = statuses[Math.min(round++, statuses.length - 1)];
      if (status instanceof Error) throw status;
      return { value: [status] };
    };
    return waitForSolana(node.rpc, HASH, { every: 1, signal: AbortSignal.timeout(2_000), ...options } as never);
  };
  const seen = (confirmationStatus: string, err: unknown = null) => ({ confirmationStatus, err, slot: 1, confirmations: 1 });

  it("waits until enough nodes agree, also when the connection drops", async () => {
    expect(await follow([null, httpError(502), seen("processed"), seen("confirmed")])).toEqual({ status: "confirmed", hash: HASH });
    expect(await follow([seen("finalized", { InstructionError: [2, { Custom: 1 }] })])).toEqual({ status: "failed", hash: HASH });
  });

  it("sends it again while nobody has seen it", async () => {
    await follow([null, null, null, null, null, null, seen("confirmed")], { wire: "AAAA", lastBlock: 1_150 });
    expect(sentOnes()).toEqual(["AAAA", "AAAA"]);
  });

  it("only gives up when it cannot land any more", async () => {
    expect(await follow([null], { height: 1_191, lastBlock: 1_150 })).toEqual({ status: "expired", hash: HASH });
    expect(await follow([seen("confirmed")], { height: 9_999, lastBlock: 1_150 })).toMatchObject({ status: "confirmed" });
    await expect(follow([null], { height: 1_190, lastBlock: 1_150 })).rejects.toThrow();
  });

  it("goes on after a reload, from what was saved", async () => {
    node.answers.getBlockHeight = () => 1_000;
    node.answers.getSignatureStatuses = () => ({ value: [seen("confirmed")] });
    const sent = sentTransfer(draft, { hash: HASH, lastBlock: 1_150 }, 0);
    expect(sent.lastBlock).toBe(1_150);
    expect(await engine().waitForLanding(sent, { signal: AbortSignal.timeout(2_000), onNonce: () => {} })).toEqual({ status: "confirmed", hash: HASH });
  });
});

it("asks again when the server is busy, but not when it says no", async () => {
  const statuses = [503, 200, 403];
  let asked = 0;
  const server = createServer((request, response) => {
    const status = statuses[asked++];
    response.writeHead(status, { "content-type": "application/json" });
    response.end(status === 200 ? '{"jsonrpc":"2.0","id":1,"result":18446744073709551615}' : "{}");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const rpc = solanaRpc(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  expect(await rpc.getBlockHeight().send()).toBe(18_446_744_073_709_551_615n);
  await expect(rpc.getBlockHeight().send()).rejects.toThrow();
  expect(asked).toBe(3);
  server.close();
});
