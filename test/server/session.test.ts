import { privateKeyToAccount } from "viem/accounts";
import { createSiweMessage } from "viem/siwe";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE, GET, POST } from "@/app/api/session/route";
import { POST as startSignIn } from "@/app/api/session/nonce/route";
import { siteAddress, siteProblem } from "@/server/site";
import { signInText } from "@/wallet/sign-in";
import { type Chain, startChain } from "../support/chain";
import { testAccount } from "../support/contracts";
import { startFakeAlchemy } from "../support/fake-alchemy";
import { cookieOf, requestFrom, SECRET } from "../support/session";

const me = privateKeyToAccount(`0x${"17".repeat(32)}`);
const stranger = privateKeyToAccount(`0x${"18".repeat(32)}`);

beforeEach(() => void vi.stubEnv("SESSION_SECRET", SECRET));
afterEach(() => void vi.unstubAllEnvs());

const cookieFrom = (response: Response) => response.headers.get("set-cookie")!.split(";")[0];

async function start(cookie?: string) {
  const response = await startSignIn(requestFrom("/api/session/nonce", cookie, { method: "POST" }));
  return { cookie: cookieFrom(response), nonce: ((await response.json()) as { nonce: string }).nonce };
}

const textFor = (nonce: string, change: Partial<Parameters<typeof signInText>[0]> = {}) =>
  signInText({
    domain: "localhost:3000",
    accountAddress: me.address,
    uri: "http://localhost:3000",
    version: "1",
    chainId: "eip155:84532",
    nonce,
    issuedAt: new Date().toISOString(),
    ...change,
  });

const finish = (cookie: string, message: string, signature: string, headers = {}) =>
  POST(requestFrom("/api/session", cookie, { method: "POST", headers, body: JSON.stringify({ message, signature }) }));

const whoIs = async (cookie: string) => ((await (await GET(requestFrom("/api/session", cookie))).json()) as { address: string | null }).address;

it("writes the message that viem would write", () => {
  const issuedAt = new Date("2026-12-26T10:00:00.000Z");
  const expirationTime = new Date("2026-12-27T10:00:00.000Z");
  const same = { domain: "localhost:3000", uri: "http://localhost:3000", version: "1", nonce: "abcdefgh12345", statement: "Sign in." } as const;
  expect(
    signInText({ ...same, accountAddress: me.address, chainId: "eip155:1", issuedAt: issuedAt.toISOString(), expirationTime: expirationTime.toISOString() }),
  ).toBe(createSiweMessage({ ...same, address: me.address, chainId: 1, issuedAt, expirationTime }));
});

describe("signing in", () => {
  it("opens a session for whoever signed, in a cookie that scripts cannot read", async () => {
    const { cookie, nonce } = await start();
    const message = textFor(nonce);
    const response = await finish(cookie, message, await me.signMessage({ message }));
    expect([response.status, await response.json()]).toEqual([200, { address: me.address }]);
    expect(response.headers.get("set-cookie")).toMatch(/^doorstep=.*HttpOnly; SameSite=Lax$/);
    expect(response.headers.get("set-cookie")).not.toContain(me.address);
    expect(await whoIs(cookieFrom(response))).toBe(me.address);
  });

  it.each<[string, Partial<Parameters<typeof signInText>[0]>]>([
    ["for another site", { domain: "evil.example" }],
    ["that opens another site", { uri: "https://evil.example" }],
    ["with another nonce", { nonce: "abcdefgh12345678" }],
    ["that is out of date", { expirationTime: "2020-01-01T00:00:00Z" }],
    ["in the name of somebody else", { accountAddress: stranger.address }],
  ])("refuses a message %s", async (_name, change) => {
    const { cookie, nonce } = await start();
    const message = textFor(nonce, change);
    const response = await finish(cookie, message, await me.signMessage({ message }));
    expect([response.status, await response.json()]).toEqual([401, { problem: "bad-signature" }]);
    expect(await whoIs(cookieFrom(response))).toBeNull();
  });

  it("gives every nonce one try", async () => {
    const { cookie, nonce } = await start();
    const message = textFor(nonce);
    const signature = await me.signMessage({ message });
    const wrong = await finish(cookie, message, await stranger.signMessage({ message }));
    expect(wrong.status).toBe(401);
    expect((await finish(cookieFrom(wrong), message, signature)).status).toBe(401);
    expect((await finish("none=1", message, signature)).status).toBe(401);
  });

  it("keeps the session that is there until the next one succeeds", async () => {
    const { cookie, nonce } = await start(await cookieOf(stranger.address));
    expect(await whoIs(cookie)).toBe(stranger.address);
    const message = textFor(nonce);
    expect(await whoIs(cookieFrom(await finish(cookie, message, await me.signMessage({ message }))))).toBe(me.address);
  });

  it("does not serve other sites", async () => {
    const headers = { "sec-fetch-site": "cross-site" };
    expect((await startSignIn(requestFrom("/api/session/nonce", undefined, { method: "POST", headers }))).status).toBe(403);
    expect((await finish("a=1", "", "", headers)).status).toBe(403);
    expect((await DELETE(requestFrom("/api/session", undefined, { method: "DELETE", headers }))).status).toBe(403);
  });
});

it("signs out", async () => {
  const response = await DELETE(requestFrom("/api/session", await cookieOf(me.address), { method: "DELETE" }));
  expect(response.headers.get("set-cookie")).toMatch(/^doorstep=; Max-Age=0/);
});

it("does not accept a cookie that was sealed with something else", async () => {
  const cookie = await cookieOf(me.address);
  vi.stubEnv("SESSION_SECRET", "x".repeat(40));
  expect(await whoIs(cookie)).toBeNull();
});

describe("on a public site", () => {
  beforeEach(() => void vi.stubEnv("NODE_ENV", "production"));

  it("needs a secret and an address of its own", () => {
    expect(siteProblem("localhost:3000")).toBeNull();
    expect(siteProblem("wallet.example")).toBe("no-address");
    vi.stubEnv("APP_URL", "https://wallet.example");
    expect(siteProblem("wallet.example")).toBeNull();
    expect(siteProblem("copy.example")).toBe("other-address");
    vi.stubEnv("SESSION_SECRET", "short");
    expect(siteProblem("wallet.example")).toBe("no-secret");
  });

  it("never takes the address from the request", () => {
    vi.stubEnv("APP_URL", "https://wallet.example");
    expect(siteAddress("evil.example")?.host).toBe("wallet.example");
    vi.stubEnv("APP_URL", "");
    expect(siteAddress("evil.example")).toBeNull();
    expect(siteAddress("localhost.evil.example")).toBeNull();
  });

  it("only sends the cookie over https", async () => {
    vi.stubEnv("APP_URL", "https://localhost:3000");
    const response = await startSignIn(requestFrom("/api/session/nonce", undefined, { method: "POST" }));
    expect(response.headers.get("set-cookie")).toContain("Secure");
  });
});

describe("an account that is a contract", () => {
  let chain: Chain;
  beforeAll(async () => {
    chain = await startChain(8641);
  });
  afterAll(() => chain.stop());

  it("can sign in if its contract agrees", async () => {
    const fake = await startFakeAlchemy(async ({ body }) => {
      const response = await fetch(chain.url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      return { body: await response.json() };
    });
    for (const [name, value] of Object.entries(fake.env)) vi.stubEnv(name, value);
    await chain.client.setBalance({ address: me.address, value: 10n ** 18n });
    await chain.client.impersonateAccount({ address: me.address });
    const hash = await chain.client.deployContract({ ...testAccount, args: [], account: me.address });
    const account = (await chain.client.waitForTransactionReceipt({ hash })).contractAddress!;

    const attempt = async (signer: typeof me) => {
      const { cookie, nonce } = await start();
      const message = textFor(nonce, { accountAddress: account });
      return (await finish(cookie, message, await signer.signMessage({ message }))).status;
    };
    expect(await attempt(me)).toBe(200);
    expect(await attempt(stranger)).toBe(401);
    await fake.stop();
  });
});
