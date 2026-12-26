import { generateKeyPairSigner, getBase58Decoder, getUtf8Encoder, type KeyPairSigner, signBytes } from "@solana/kit";
import { sealData } from "iron-session";
import { privateKeyToAccount } from "viem/accounts";
import { createSiweMessage } from "viem/siwe";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE, GET, POST } from "@/app/api/session/route";
import { POST as startSignIn } from "@/app/api/session/nonce/route";
import { siteAddress, siteProblem } from "@/server/site";
import type { Accounts } from "@/wallet/address";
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

const whoIs = async (cookie: string) => ((await (await GET(requestFrom("/api/session", cookie))).json()) as { accounts: Accounts }).accounts;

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
    expect([response.status, await response.json()]).toEqual([200, { accounts: { evm: me.address } }]);
    expect(response.headers.get("set-cookie")).toMatch(/^doorstep=.*HttpOnly; SameSite=Lax$/);
    expect(response.headers.get("set-cookie")).not.toContain(me.address);
    expect(await whoIs(cookieFrom(response))).toEqual({ evm: me.address });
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
    expect(await whoIs(cookieFrom(response))).toEqual({});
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
    expect(await whoIs(cookie)).toEqual({ evm: stranger.address });
    const message = textFor(nonce);
    expect(await whoIs(cookieFrom(await finish(cookie, message, await me.signMessage({ message }))))).toEqual({ evm: me.address });
  });

  it("does not serve other sites", async () => {
    const headers = { "sec-fetch-site": "cross-site" };
    expect((await startSignIn(requestFrom("/api/session/nonce", undefined, { method: "POST", headers }))).status).toBe(403);
    expect((await finish("a=1", "", "", headers)).status).toBe(403);
    expect((await DELETE(requestFrom("/api/session", undefined, { method: "DELETE", headers }))).status).toBe(403);
  });
});

describe("with an account on Solana", () => {
  const inADay = () => new Date(Date.now() + 86_400_000).toISOString();
  const textOf = (signer: KeyPairSigner, nonce: string, change: Partial<Parameters<typeof signInText>[0]> = {}) =>
    textFor(nonce, { accountAddress: signer.address, chainId: "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp", expirationTime: inADay(), ...change });
  const sign = async (signer: KeyPairSigner, text: string) =>
    getBase58Decoder().decode(await signBytes(signer.keyPair.privateKey, getUtf8Encoder().encode(text)));

  let lan: KeyPairSigner, other: KeyPairSigner;
  beforeAll(async () => {
    [lan, other] = await Promise.all([generateKeyPairSigner(), generateKeyPairSigner()]);
  });

  it("opens a session, with or without a sentence in the message", async () => {
    for (const statement of [undefined, "Sign in to see your wallet."]) {
      const { cookie, nonce } = await start();
      const message = textOf(lan, nonce, { statement });
      expect(message).toContain(`localhost:3000 wants you to sign in with your Solana account:\n${lan.address}\n`);
      const response = await finish(cookie, message, await sign(lan, message));
      expect([response.status, await response.json()]).toEqual([200, { accounts: { solana: lan.address } }]);
    }
  });

  it.each<[string, Partial<Parameters<typeof signInText>[0]>]>([
    ["for another site", { domain: "evil.example" }],
    ["that opens another site", { uri: "https://evil.example" }],
    ["with another nonce", { nonce: "abcdefgh12345678" }],
    ["that is out of date", { expirationTime: "2020-01-01T00:00:00Z" }],
    ["that never ends", { expirationTime: undefined }],
    ["with something between the lines", { statement: "Hello\nURI: https://evil.example" }],
    ["in the name of an address that starts with 0x", { accountAddress: me.address }],
  ])("refuses a message %s", async (_name, change) => {
    const { cookie, nonce } = await start();
    const message = textOf(lan, nonce, change);
    const response = await finish(cookie, message, await sign(lan, message));
    expect([response.status, await response.json()]).toEqual([401, { problem: "bad-signature" }]);
  });

  it("refuses what somebody else signed", async () => {
    const { cookie, nonce } = await start();
    const message = textOf(lan, nonce);
    expect((await finish(cookie, message, await sign(other, message))).status).toBe(401);
  });

  it("adds it to the account that is there, and takes one away again", async () => {
    const { cookie, nonce } = await start(await cookieOf(me.address));
    const message = textOf(lan, nonce);
    const both = cookieFrom(await finish(cookie, message, await sign(lan, message)));
    expect(await whoIs(both)).toEqual({ evm: me.address, solana: lan.address });

    const remove = async (kind: string) => {
      const response = await DELETE(requestFrom(`/api/session?kind=${kind}`, both, { method: "DELETE" }));
      expect(await response.json()).toEqual({ accounts: await whoIs(cookieFrom(response)) });
      return whoIs(cookieFrom(response));
    };
    expect(await remove("evm")).toEqual({ solana: lan.address });
    expect(await remove("solana")).toEqual({ evm: me.address });
  });

  it("does not make the first account last longer", async () => {
    const { cookie, nonce } = await start(await cookieOf(me.address, Date.now() + 2_000));
    const message = textOf(lan, nonce);
    const both = cookieFrom(await finish(cookie, message, await sign(lan, message)));
    vi.useFakeTimers({ now: Date.now() + 3_000, toFake: ["Date"] });
    expect(await whoIs(both)).toEqual({});
    vi.useRealTimers();
  });
});

it("signs out", async () => {
  const response = await DELETE(requestFrom("/api/session", await cookieOf(me.address), { method: "DELETE" }));
  expect(response.headers.get("set-cookie")).toMatch(/^doorstep=; Max-Age=0/);
});

it("signs out with the last account", async () => {
  const response = await DELETE(requestFrom("/api/session?kind=evm", await cookieOf(me.address), { method: "DELETE" }));
  expect(response.headers.get("set-cookie")).toMatch(/^doorstep=; Max-Age=0/);
});

it("asks somebody with a cookie from before Solana to sign in again", async () => {
  const signedIn = { address: me.address, until: Date.now() + 60_000 };
  expect(await whoIs(`doorstep=${await sealData({ signedIn }, { password: SECRET })}`)).toEqual({});
});

it("does not accept a cookie that was sealed with something else", async () => {
  const cookie = await cookieOf(me.address);
  vi.stubEnv("SESSION_SECRET", "x".repeat(40));
  expect(await whoIs(cookie)).toEqual({});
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
