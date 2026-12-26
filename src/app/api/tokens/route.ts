import type { NextRequest } from "next/server";
import { readTokens } from "@/server/alchemy";
import { alchemyProblemResponse, whoAsks } from "@/server/guard";
import { toJson } from "@/wallet/token";

export async function GET(request: NextRequest) {
  const { address, refusal } = await whoAsks(request);
  if (refusal) return refusal;

  try {
    return Response.json(toJson(await readTokens(address)), { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return alchemyProblemResponse(error);
  }
}
