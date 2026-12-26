import { sealData } from "iron-session";
import { NextRequest } from "next/server";
import { type Accounts, type Address, isEvm } from "@/wallet/address";

export const SECRET = "a-secret-that-only-the-tests-use-0123456789";

/** The cookie of somebody who signed in, as the server would seal it. */
export async function cookieOf(who: Address | Accounts, until = Date.now() + 60_000): Promise<string> {
  const accounts = typeof who !== "string" ? who : isEvm(who) ? { evm: who } : { solana: who };
  return `doorstep=${await sealData({ signedIn: { accounts, until } }, { password: SECRET })}`;
}

/** A request from this site, by whoever has the cookie. */
export const requestFrom = (path: string, cookie?: string, init: { method?: string; headers?: Record<string, string>; body?: string } = {}) =>
  new NextRequest(`http://localhost:3000${path}`, {
    ...init,
    headers: { host: "localhost:3000", ...(cookie ? { cookie } : {}), ...init.headers },
  });
