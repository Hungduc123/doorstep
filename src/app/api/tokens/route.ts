import type { NextRequest } from "next/server";
import { getAddress, isAddress } from "viem";
import { readTokens } from "@/server/alchemy";
import { alchemyProblemResponse, isFromThisSite, problemResponse } from "@/server/guard";
import { toJson } from "@/wallet/token";

export async function GET(request: NextRequest) {
  if (!isFromThisSite(request)) return problemResponse("other-site", 403);

  const address = request.nextUrl.searchParams.get("address") ?? "";
  if (!isAddress(address, { strict: false })) return problemResponse("bad-address", 400);

  try {
    const list = await readTokens(getAddress(address));
    return Response.json(toJson(list), { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return alchemyProblemResponse(error);
  }
}
