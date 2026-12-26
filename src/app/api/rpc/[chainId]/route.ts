import type { NextRequest } from "next/server";
import { askNetwork } from "@/server/alchemy";
import { alchemyProblemResponse, isFromThisSite, problemResponse } from "@/server/guard";
import { MAX_BODY_BYTES, readRpcBody } from "@/server/rpc-policy";
import { readSession } from "@/server/session";
import { isNetworkId } from "@/wallet/networks";

export async function POST(request: NextRequest, context: RouteContext<"/api/rpc/[chainId]">) {
  if (!isFromThisSite(request)) return problemResponse("other-site", 403);
  if (!(await readSession(request.cookies))) return problemResponse("signed-out", 401);

  const chainId = Number((await context.params).chainId);
  if (!isNetworkId(chainId)) return problemResponse("unknown-network", 404);

  const text = await request.text();
  if (Buffer.byteLength(text) > MAX_BODY_BYTES) return problemResponse("too-large", 413);

  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return problemResponse("not-json", 400);
  }
  const calls = readRpcBody(body);
  if (!calls) return problemResponse("not-allowed", 403);

  try {
    return Response.json(await askNetwork(chainId, calls), { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return alchemyProblemResponse(error);
  }
}
