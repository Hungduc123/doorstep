import { getBase64EncodedWireTransaction } from "@solana/kit";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/rpc/[chainId]/route";
import type { SolanaAddress } from "@/wallet/address";
import { toTransaction } from "@/wallet/solana/facts";
import { startFakeAlchemy, TEST_KEY } from "../support/fake-alchemy";
import { cookieOf, requestFrom, SECRET } from "../support/session";

type Fake = Awaited<ReturnType<typeof startFakeAlchemy>>;
let fake: Fake;
/** What Alchemy answers to a trial run. Plans and networks without it refuse the whole request. */
let trialStatus: number;

beforeEach(async () => {
  trialStatus = 200;
  fake = await startFakeAlchemy(({ body }) => {
    if (JSON.stringify(body).includes("eth_simulateV1") && trialStatus !== 200) return { status: trialStatus, body: {} };
    const reply = ({ id }: { id: number }) => ({ jsonrpc: "2.0", id, result: "0x1" });
    return { body: Array.isArray(body) ? body.map(reply) : reply(body) };
  });
  for (const [name, value] of Object.entries(fake.env)) vi.stubEnv(name, value);
  vi.stubEnv("SESSION_SECRET", SECRET);
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await fake.stop();
});

const post = async (body: unknown, chainId = "84532", headers: Record<string, string> = {}, cookie?: string) =>
  POST(
    requestFrom(`/api/rpc/${chainId}`, cookie ?? (await cookieOf("0x82c42AAf30665C64470129f8c6b2e90E52E4a603")), {
      method: "POST",
      headers,
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
    { params: Promise.resolve({ chainId }) },
  );
const call = (method: string, id = 1) => ({ jsonrpc: "2.0", id, method, params: [] });

describe("POST /api/rpc/[chainId]", () => {
  it("passes reads on to the right network", async () => {
    const response = await post(call("eth_blockNumber"));
    expect(await response.json()).toEqual({ jsonrpc: "2.0", id: 1, result: "0x1" });
    expect(fake.asked).toEqual([{ kind: "rpc", network: "base-sepolia", key: TEST_KEY, body: call("eth_blockNumber") }]);
  });

  it("passes several reads on together", async () => {
    const response = await post([call("eth_call", 1), call("eth_getBalance", 2)]);
    expect(await response.json()).toHaveLength(2);
    expect(fake.asked).toHaveLength(1);
  });

  it.each([400, 403])("keeps the other answers when trial runs are refused with status %i", async (status) => {
    trialStatus = status;
    const response = await post([call("eth_getBalance", 1), call("eth_simulateV1", 2), call("eth_getCode", 3)]);
    const answers = (await response.json()) as { id: number; result?: string; error?: { code: number } }[];
    expect(response.status).toBe(200);
    expect(answers.map(({ id, result, error }) => [id, result ?? error?.code])).toEqual([
      [1, "0x1"],
      [3, "0x1"],
      [2, -32601],
    ]);
  });

  it("does not pretend that trial runs are missing when Alchemy is only busy", async () => {
    trialStatus = 429;
    const response = await post(call("eth_simulateV1"));
    expect([response.status, await response.json()]).toEqual([503, { problem: "busy" }]);
  });

  it.each([
    ["a signed transaction", call("eth_sendRawTransaction")],
    ["a method that can be expensive", call("debug_traceTransaction")],
    ["a bad call hidden among good ones", [call("eth_call"), call("eth_sendRawTransaction", 2)]],
    ["too many calls at once", Array.from({ length: 21 }, (_, id) => call("eth_call", id))],
    ["an empty list", []],
    ["something else entirely", "null"],
  ])("refuses %s", async (_name, body) => {
    expect((await post(body)).status).toBe(403);
    expect(fake.asked).toEqual([]);
  });

  it("refuses somebody who is not signed in", async () => {
    expect((await post(call("eth_call"), "84532", {}, "none=1")).status).toBe(401);
    expect(fake.asked).toEqual([]);
  });

  it("refuses other sites, unknown networks, broken and huge requests", async () => {
    expect((await post(call("eth_call"), "84532", { "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect((await post(call("eth_call"), "5")).status).toBe(404);
    expect((await post(call("eth_call"), "toString")).status).toBe(404);
    expect((await post("{ broken")).status).toBe(400);
    expect((await post({ ...call("eth_call"), params: ["x".repeat(70_000)] })).status).toBe(413);
    expect(fake.asked).toEqual([]);
  });

  it("drops fields that do not belong in a call", async () => {
    await post({ ...call("eth_call"), extra: "hello" });
    expect(fake.asked[0].body).toEqual(call("eth_call"));
  });

  it("never repeats the key, even when Alchemy does", async () => {
    vi.stubEnv("ALCHEMY_API_KEY", "another-secret-key");
    const response = await post(call("eth_call"));
    const text = await response.text();
    expect([response.status, JSON.parse(text)]).toEqual([502, { problem: "bad-key" }]);
    expect(text).not.toContain("another-secret-key");
  });
});

describe("POST /api/rpc/solana", () => {
  const ME = "EfnWYCroPXr49sT9FZ795EVb2bPNWWU3vfTrPPeejjPw" as SolanaAddress;
  const LAN = "DNRbnb47E95rS3MxioThHTzBFyaAgpYwyFBG7YzhmSGU" as SolanaAddress;
  const lifetime = { blockhash: "11111111111111111111111111111111" as never, lastValidBlockHeight: 1n };
  const paidBy = (payer: SolanaAddress) => getBase64EncodedWireTransaction(toTransaction(payer, [], lifetime));
  const ask = async (method: string, params: unknown[] = [], network = "solana") =>
    post({ jsonrpc: "2.0", id: 1, method, params }, network, {}, await cookieOf({ solana: ME }));

  it("passes the answer on letter by letter, because its numbers can be too large for JavaScript", async () => {
    const text = '{"jsonrpc":"2.0","result":{"value":18446744073709551615},"id":1}';
    await fake.stop();
    fake = await startFakeAlchemy(() => ({ body: text }));
    vi.stubEnv("ALCHEMY_RPC_URL", fake.env.ALCHEMY_RPC_URL);
    const response = await ask("getBalance", [ME], "solana-devnet");
    expect(await response.text()).toBe(text);
    expect(fake.asked).toMatchObject([{ network: "solana-devnet", body: { method: "getBalance", params: [ME] } }]);
  });

  it("only sends what this person pays for", async () => {
    expect((await ask("sendTransaction", [paidBy(ME)])).status).toBe(200);
    expect(fake.asked).toMatchObject([{ network: "solana-mainnet", body: { method: "sendTransaction" } }]);
    fake.asked.length = 0;
    for (const params of [[paidBy(LAN)], ["AAAA"], [7], []]) expect((await ask("sendTransaction", params)).status).toBe(403);
    // Signed in, but not with an account for Solana.
    expect((await post({ jsonrpc: "2.0", id: 1, method: "sendTransaction", params: [paidBy(ME)] }, "solana")).status).toBe(403);
    expect(fake.asked).toEqual([]);
  });

  it("keeps the methods of the two kinds apart, and takes one call at a time", async () => {
    expect((await ask("eth_call")).status).toBe(403);
    expect((await ask("getProgramAccounts")).status).toBe(403);
    expect((await post(call("getBalance"))).status).toBe(403);
    expect((await post([call("getBalance")], "solana")).status).toBe(403);
    expect(fake.asked).toEqual([]);
  });
});
