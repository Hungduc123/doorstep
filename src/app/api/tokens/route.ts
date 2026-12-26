import type { NextRequest } from "next/server";
import { alchemyProblemResponse, whoAsks } from "@/server/guard";
import { readTokens } from "@/server/tokens";
import { toJson } from "@/wallet/token";

export async function GET(request: NextRequest) {
  const { accounts, networks, refusal } = await whoAsks(request);
  if (refusal) return refusal;

  try {
    return Response.json(toJson(await readTokens(accounts, networks)), { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return alchemyProblemResponse(error);
  }
}
