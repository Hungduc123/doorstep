import type { SIWXConfig, SIWXSession } from "@reown/appkit";
import { isAddress, isAddressEqual } from "viem";
import { signInText } from "@/wallet/sign-in";
import { sessionChanged } from "./session-change";

const A_DAY = 24 * 60 * 60 * 1000;

async function ask<T>(path: string, method: "GET" | "POST" | "DELETE", body?: unknown): Promise<T> {
  const response = await fetch(path, {
    method,
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const answer = (await response.json()) as T & { problem?: string };
  if (!response.ok) throw new Error(`Doorstep could not do this: ${answer.problem}`);
  return answer;
}

const open = async ({ message, signature }: Pick<SIWXSession, "message" | "signature">) => {
  await ask("/api/session", "POST", { message, signature });
  sessionChanged();
};
const close = async () => {
  await ask("/api/session", "DELETE");
  sessionChanged();
};

/** AppKit only counts these. The signature stays on the server. */
const sessionOf = (chainId: SIWXSession["data"]["chainId"], accountAddress: string): SIWXSession => ({
  data: { chainId, accountAddress, domain: window.location.host, uri: window.location.origin, version: "1", nonce: "" },
  message: "",
  signature: "",
});

/**
 * Connects AppKit to the "doorstep" session. AppKit asks for a signature as soon
 * as a wallet is connected that has no session yet. The server checks it and
 * answers with a cookie, which scripts on this page cannot read.
 */
export const signIn: SIWXConfig = {
  async createMessage({ chainId, accountAddress }) {
    const { nonce } = await ask<{ nonce: string }>("/api/session/nonce", "POST");
    const now = Date.now();
    const data = {
      chainId,
      accountAddress,
      domain: window.location.host,
      uri: window.location.origin,
      version: "1",
      nonce,
      statement: "Sign in to Doorstep. This is free and does not move any tokens.",
      issuedAt: new Date(now).toISOString(),
      expirationTime: new Date(now + A_DAY).toISOString(),
    };
    return { ...data, toString: () => signInText(data) };
  },

  addSession: open,

  /** Some wallets connect and sign in one step. They sign once for every network, and one of those is enough. */
  async setSessions(sessions) {
    if (sessions.length === 0) return close();
    await open(sessions[0]);
  },

  /** The session belongs to the address, so changing networks does not ask for another signature. */
  async getSessions(chainId, address) {
    // After a reload with a locked wallet, AppKit 2.0.0 asks about the address "undefined".
    // Nobody can sign then, and the session that is there goes on.
    if (!isAddress(address)) return [sessionOf(chainId, address)];
    const { address: signedIn } = await ask<{ address: string | null }>("/api/session", "GET");
    return signedIn && isAddressEqual(signedIn as typeof address, address) ? [sessionOf(chainId, address)] : [];
  },

  revokeSession: close,
  /** Whoever does not sign is disconnected again. */
  getRequired: () => true,
  signOutOnDisconnect: true,
};
