import "server-only";
import type { NextRequest } from "next/server";
import { type Address, isAddress, isAddressEqual } from "viem";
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

/**
 * The routes that read a wallet only do so for its owner. The page says which
 * address it is showing, because somebody can sign in with another account while
 * it is still open.
 */
export async function whoAsks(
  request: NextRequest,
): Promise<{ address: Address; refusal?: undefined } | { address?: undefined; refusal: Response }> {
  if (!isFromThisSite(request)) return { refusal: problemResponse("other-site", 403) };
  const session = await readSession(request.cookies);
  if (!session) return { refusal: problemResponse("signed-out", 401) };
  const shown = request.nextUrl.searchParams.get("address") ?? "";
  const isOwn = isAddress(shown, { strict: false }) && isAddressEqual(shown, session.address);
  return isOwn ? { address: session.address } : { refusal: problemResponse("other-account", 403) };
}
