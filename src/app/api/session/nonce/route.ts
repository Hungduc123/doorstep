import type { NextRequest } from "next/server";
import { generateSiweNonce } from "viem/siwe";
import { isFromThisSite, problemResponse } from "@/server/guard";
import { openSession, SIGN_IN_LASTS } from "@/server/session";

/** The start of a sign-in. Whoever is signed in stays so until the next one succeeds. */
export async function POST(request: NextRequest) {
  if (!isFromThisSite(request)) return problemResponse("other-site", 403);

  const headers = new Headers({ "cache-control": "no-store" });
  const session = await openSession(request, headers);
  if (!session) return problemResponse("no-secret", 503);

  const nonce = generateSiweNonce();
  session.signingIn = { nonce, until: Date.now() + SIGN_IN_LASTS };
  await session.save();
  return Response.json({ nonce }, { headers });
}
