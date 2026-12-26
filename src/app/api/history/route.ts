import type { NextRequest } from "next/server";
import { alchemyProblemResponse, problemResponse, whoAsks } from "@/server/guard";
import { readCursor, readHistory } from "@/server/history";
import { historyToJson } from "@/wallet/history";

export async function GET(request: NextRequest) {
  const { address, refusal } = await whoAsks(request);
  if (refusal) return refusal;

  const cursor = readCursor(request.nextUrl.searchParams.get("after"));
  if (!cursor) return problemResponse("not-allowed", 400);

  try {
    const page = await readHistory(address, cursor);
    return Response.json(historyToJson(page), { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return alchemyProblemResponse(error);
  }
}
