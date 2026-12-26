import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/rpc/[chainId]/route";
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
