import "server-only";
import { AlchemyError, type AlchemyProblem } from "./alchemy";

/**
 * Both API routes spend the owner's Alchemy quota, so they only serve this site.
 * Browsers set Sec-Fetch-Site themselves and pages cannot change it. Programs
 * outside a browser can, so a busy public site needs a rate limit as well.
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
