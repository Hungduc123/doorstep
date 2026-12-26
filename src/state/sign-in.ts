import type { SIWXConfig, SIWXSession } from "@reown/appkit";
import { type Accounts, accountsIn, sameAddress, toAddress } from "@/wallet/address";
import type { Kind } from "@/wallet/networks";
import { signInText } from "@/wallet/sign-in";
import { sessionChanged } from "./session-change";

const A_DAY = 24 * 60 * 60 * 1000;

/** What the server said last about who is signed in. */
let signedIn: Accounts = {};

async function ask(path: string, method: "GET" | "POST" | "DELETE", body?: unknown): Promise<{ accounts?: Accounts; nonce?: string }> {
  const response = await fetch(path, {
    method,
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const answer = (await response.json()) as { accounts?: Accounts; nonce?: string; problem?: string };
  if (!response.ok) throw new Error(`Doorstep could not do this: ${answer.problem}`);
  if (answer.accounts) signedIn = answer.accounts;
  return answer;
}

const open = async ({ message, signature }: Pick<SIWXSession, "message" | "signature">) => {
  await ask("/api/session", "POST", { message, signature });
  sessionChanged();
};

/** Ends the session, or takes one account out of it. */
export const close = async (kind?: Kind) => {
  await ask(`/api/session${kind ? `?kind=${kind}` : ""}`, "DELETE");
  sessionChanged();
};

export const isSignedIn = (kind: Kind) => signedIn[kind] !== undefined;

/** AppKit only counts these. The signature stays on the server. */
const sessionOf = (chainId: SIWXSession["data"]["chainId"], accountAddress: string): SIWXSession => ({
  data: { chainId, accountAddress, domain: window.location.host, uri: window.location.origin, version: "1", nonce: "" },
  message: "",
  signature: "",
});

type Connected = {
  /** True if AppKit has an account of this kind right now. */
  has(kind: Kind): boolean;
  /** The kind that AppKit's window is about. */
  active(): Kind;
};

const other = (kind: Kind): Kind => (kind === "evm" ? "solana" : "evm");

/**
 * Connects AppKit to the "doorstep" session. AppKit asks for a signature as soon
 * as a wallet is connected that has no session yet. The server checks it and
 * answers with a cookie, which scripts on this page cannot read.
 */
export const signInWith = (connected: Connected): SIWXConfig => ({
  async createMessage({ chainId, accountAddress }) {
    const { nonce } = await ask("/api/session/nonce", "POST");
    const now = Date.now();
    const data = {
      chainId,
      accountAddress,
      domain: window.location.host,
      uri: window.location.origin,
      version: "1",
      nonce: nonce!,
      statement: "Sign in to Doorstep. This is free and does not move any tokens.",
      issuedAt: new Date(now).toISOString(),
      expirationTime: new Date(now + A_DAY).toISOString(),
    };
    return { ...data, toString: () => signInText(data) };
  },

  addSession: open,

  /**
   * Some wallets connect and sign in one step. They sign once for every network, and one of those is enough.
   *
   * An empty list means that a wallet was disconnected. AppKit does not say which
   * one, so the session goes on with the accounts that are still there.
   */
  async setSessions(sessions) {
    if (sessions.length > 0) return open(sessions[0]);
    const kinds: Kind[] = ["evm", "solana"];
    const stays = kinds.filter((kind) => isSignedIn(kind) && connected.has(kind));
    if (stays.length === 0) return close();
    if (stays.length < accountsIn(signedIn).length) return close(other(stays[0]));
  },

  /** The session belongs to the address, so changing networks does not ask for another signature. */
  async getSessions(chainId, text) {
    const address = toAddress(text);
    // After a reload with a locked wallet, AppKit 2.0.0 asks about the address "undefined".
    // Nobody can sign then, and the session that is there goes on.
    if (!address) return [sessionOf(chainId, text)];
    await ask("/api/session", "GET");
    return accountsIn(signedIn).some((own) => sameAddress(own, address)) ? [sessionOf(chainId, text)] : [];
  },

  revokeSession: async () => close(),
  /** Whoever does not sign is disconnected again. Somebody who adds a second account can change their mind. */
  getRequired: () => !isSignedIn(other(connected.active())),
  signOutOnDisconnect: true,
});
