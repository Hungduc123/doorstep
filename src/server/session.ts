import "server-only";
import { getIronSession, unsealData, webCookies } from "iron-session";
import { type Accounts, accountsIn } from "@/wallet/address";
import { sessionSecret, siteAddress } from "./site";

const COOKIE = "doorstep";
const MINUTE = 60_000;
export const SIGN_IN_LASTS = 10 * MINUTE;
export const SESSION_LASTS = 24 * 60 * MINUTE;

/** Somebody proved that they own these accounts: one for Ethereum, one for Solana, or both. */
export type Session = { accounts: Accounts; until: number };

/** What is sealed inside the cookie. The browser carries it, but cannot read or change it. */
type Sealed = {
  /** Handed out for one sign-in. It has to come back inside the signed message. */
  signingIn?: { nonce: string; until: number };
  signedIn?: Session;
};

const seal = { ttl: SESSION_LASTS / 1000 };

type ReadCookies = { get(name: string): { value: string } | undefined };

/** For pages (`await cookies()`) and for requests (`request.cookies`). */
export async function readSession(cookies: ReadCookies): Promise<Session | null> {
  const password = sessionSecret();
  const cookie = cookies.get(COOKIE)?.value;
  if (!password || !cookie) return null;
  const { signedIn } = await unsealData<Sealed>(cookie, { ...seal, password });
  return stillGood(signedIn);
}

/** Cookies from before Solana had one address and no accounts. Whoever has one signs in again. */
const stillGood = (session: Session | undefined): Session | null =>
  session?.accounts && accountsIn(session.accounts).length > 0 && session.until > Date.now() ? session : null;

/** Adds an account to the ones that are signed in already. One of the same kind takes the place of the other. */
export function addSession(before: Session | undefined, added: Session): Session {
  const current = stillGood(before);
  if (!current) return added;
  return { accounts: { ...current.accounts, ...added.accounts }, until: Math.min(current.until, added.until) };
}

/** For the routes that change the session. The new cookie goes into `headers`. */
export async function openSession(request: Request, headers: Headers) {
  const password = sessionSecret();
  if (!password) return null;
  return getIronSession<Sealed>(webCookies(request, headers), {
    ...seal,
    password,
    cookieName: COOKIE,
    cookieOptions: {
      httpOnly: true,
      sameSite: "lax",
      // Safari does not keep a secure cookie from http://localhost.
      secure: siteAddress(request.headers.get("host"))?.protocol === "https:",
    },
  });
}
