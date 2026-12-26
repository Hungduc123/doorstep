import { sealData } from "iron-session";
import { NextRequest } from "next/server";
import type { Address } from "viem";

export const SECRET = "a-secret-that-only-the-tests-use-0123456789";

/** The cookie of somebody who signed in, as the server would seal it. */
export async function cookieOf(address: Address, until = Date.now() + 60_000): Promise<string> {
  return `doorstep=${await sealData({ signedIn: { address, until } }, { password: SECRET })}`;
}

/** A request from this site, by whoever has the cookie. */
export const requestFrom = (path: string, cookie?: string, init: { method?: string; headers?: Record<string, string>; body?: string } = {}) =>
  new NextRequest(`http://localhost:3000${path}`, {
    ...init,
    headers: { host: "localhost:3000", ...(cookie ? { cookie } : {}), ...init.headers },
  });
