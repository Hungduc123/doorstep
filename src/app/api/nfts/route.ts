import type { NextRequest } from "next/server";
import { readCursor } from "@/server/cursor";
import { alchemyProblemResponse, problemResponse, whoAsks } from "@/server/guard";
import { NFT_LISTS, readNfts } from "@/server/nfts";

export async function GET(request: NextRequest) {
  const { address, refusal } = await whoAsks(request);
  if (refusal) return refusal;

  const cursor = readCursor(request.nextUrl.searchParams.get("after"), NFT_LISTS);
  if (!cursor) return problemResponse("not-allowed", 400);

  try {
    return Response.json(await readNfts(address, cursor), { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return alchemyProblemResponse(error);
  }
}
