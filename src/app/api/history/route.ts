import type { NextRequest } from "next/server";
import { readCursor } from "@/server/cursor";
import { alchemyProblemResponse, problemResponse, whoAsks } from "@/server/guard";
import { historyLists, readHistory, readNftHistory } from "@/server/history";
import { historyToJson } from "@/wallet/history";
import { readNftKey } from "@/wallet/nft";

/** Everything that came and went, page by page. With `nft`, only what happened to that one. */
export async function GET(request: NextRequest) {
  const { accounts, networks, refusal } = await whoAsks(request);
  if (refusal) return refusal;

  const query = request.nextUrl.searchParams;
  const one = query.get("nft");
  const nft = one === null ? null : readNftKey(one);
  const cursor = readCursor(query.get("after"), historyLists(networks));
  if (!cursor || (one !== null && !nft)) return problemResponse("not-allowed", 400);

  try {
    const page = await (nft ? readNftHistory(accounts, nft) : readHistory(accounts, networks, cursor));
    return Response.json(historyToJson(page), { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return alchemyProblemResponse(error);
  }
}
