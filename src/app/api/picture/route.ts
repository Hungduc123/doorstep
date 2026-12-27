import type { NextRequest } from "next/server";
import { isFromThisSite, problemResponse } from "@/server/guard";
import { fetchPicture, openSeal } from "@/server/pictures";
import { readSession } from "@/server/session";

/** A picture of an NFT from the site where it is, without telling that site who looks at it. */
export async function GET(request: NextRequest) {
  if (!isFromThisSite(request)) return problemResponse("other-site", 403);
  if (!(await readSession(request.cookies))) return problemResponse("signed-out", 401);
  const source = openSeal(request.nextUrl.searchParams);
  if (!source) return problemResponse("not-allowed", 403);
  return (await fetchPicture(source)) ?? problemResponse("no-picture", 404);
}
