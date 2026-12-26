import type { NextRequest } from "next/server";
import { readCursor } from "@/server/cursor";
import { alchemyProblemResponse, problemResponse, whoAsks } from "@/server/guard";
import { nftLists, readNfts } from "@/server/nfts";

export async function GET(request: NextRequest) {
  const { accounts, networks, refusal } = await whoAsks(request);
  if (refusal) return refusal;

  const cursor = readCursor(request.nextUrl.searchParams.get("after"), nftLists(networks));
  if (!cursor) return problemResponse("not-allowed", 400);

  try {
    // Without this kind of account none of the networks is left, and nobody is asked.
    const page = accounts.evm ? await readNfts(accounts.evm, networks, cursor) : { nfts: [], next: null, unavailable: [] };
    return Response.json(page, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return alchemyProblemResponse(error);
  }
}
