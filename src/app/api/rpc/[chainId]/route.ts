import type { NextRequest } from "next/server";
import { askNetwork, passToSolana } from "@/server/alchemy";
import { alchemyProblemResponse, isFromThisSite, problemResponse } from "@/server/guard";
import { MAX_BODY_BYTES, readRpcBody, readSolanaBody } from "@/server/rpc-policy";
import { readSession } from "@/server/session";
import { isSolana, readNetworkId } from "@/wallet/networks";

export async function POST(request: NextRequest, context: RouteContext<"/api/rpc/[chainId]">) {
  if (!isFromThisSite(request)) return problemResponse("other-site", 403);
  const session = await readSession(request.cookies);
  if (!session) return problemResponse("signed-out", 401);

  const chainId = readNetworkId((await context.params).chainId);
  if (!chainId) return problemResponse("unknown-network", 404);

  const text = await request.text();
  if (Buffer.byteLength(text) > MAX_BODY_BYTES) return problemResponse("too-large", 413);

  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return problemResponse("not-json", 400);
  }

  try {
    if (isSolana(chainId)) {
      const call = readSolanaBody(body, session.accounts.solana);
      if (!call) return problemResponse("not-allowed", 403);
      const answer = await passToSolana(chainId, call);
      return new Response(answer, { headers: { "content-type": "application/json", "cache-control": "no-store" } });
    }
    const calls = readRpcBody(body);
    if (!calls) return problemResponse("not-allowed", 403);
    return Response.json(await askNetwork(chainId, calls), { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return alchemyProblemResponse(error);
  }
}
