import "server-only";
import type { NextRequest } from "next/server";
import { type Accounts, type Address, toAddress } from "@/wallet/address";
import { kindOf, type NetworkId, readNetworkId } from "@/wallet/networks";
import { shownNetworks } from "@/wallet/shown";
import { AlchemyError, type AlchemyProblem } from "./alchemy";
import { readSession } from "./session";

/**
 * No other site can use these routes from its visitors' browsers. Browsers set
 * Sec-Fetch-Site themselves, and pages cannot change it.
 *
 * The routes that spend the owner's Alchemy quota also ask for a session. Making
 * one is free, so a busy public site needs a rate limit as well.
 */
export function isFromThisSite(request: Request): boolean {
  const site = request.headers.get("sec-fetch-site");
  return site === null || site === "same-origin";
}

const STATUS: Record<AlchemyProblem, number> = {
  "missing-key": 503,
  "bad-key": 502,
  busy: 503,
  refused: 502,
  unreachable: 502,
};

export const problemResponse = (problem: string, status: number) =>
  Response.json({ problem }, { status, headers: { "cache-control": "no-store" } });

/** Only the name of the problem goes to the browser, never the error itself. */
export function alchemyProblemResponse(error: unknown): Response {
  const problem = error instanceof AlchemyError ? error.problem : "unreachable";
  return problemResponse(problem, STATUS[problem]);
}

type Asking = {
  accounts: Accounts;
  /** The networks that the page shows. Only those that one of the accounts works on. */
  networks: NetworkId[];
  refusal?: undefined;
};

/**
 * The routes that read a wallet only do so for its owner. The page says which
 * accounts it is showing, because somebody can sign in with another one while
 * it is still open.
 */
export async function whoAsks(request: NextRequest): Promise<Asking | { accounts?: undefined; networks?: undefined; refusal: Response }> {
  if (!isFromThisSite(request)) return { refusal: problemResponse("other-site", 403) };
  const session = await readSession(request.cookies);
  if (!session) return { refusal: problemResponse("signed-out", 401) };

  const query = request.nextUrl.searchParams;
  const { evm, solana } = session.accounts;
  const shown: (Address | null | undefined)[] = query.getAll("address").map(toAddress);
  if (shown.length === 0 || !shown.every((address) => address === evm || address === solana)) {
    return { refusal: problemResponse("other-account", 403) };
  }
  const accounts: Accounts = { ...(shown.includes(evm) && { evm }), ...(shown.includes(solana) && { solana }) };

  const asked = query.get("networks");
  const ids = asked === null ? shownNetworks({}) : asked.split(",").filter(Boolean).map(readNetworkId);
  if (!ids.every((id) => id !== null)) return { refusal: problemResponse("unknown-network", 400) };
  return { accounts, networks: [...new Set(ids)].filter((id) => accounts[kindOf(id)] !== undefined) };
}
