import type { NextRequest } from "next/server";
import { isFromThisSite, problemResponse } from "@/server/guard";
import { MAX_BODY_BYTES } from "@/server/rpc-policy";
import { openSession, readSession } from "@/server/session";
import { checkSignIn } from "@/server/sign-in";
import { siteAddress } from "@/server/site";

/** Who is signed in. */
export async function GET(request: NextRequest) {
  if (!isFromThisSite(request)) return problemResponse("other-site", 403);
  const session = await readSession(request.cookies);
  return Response.json({ address: session?.address ?? null }, { headers: { "cache-control": "no-store" } });
}

/** Signs in with a message that the wallet has signed. */
export async function POST(request: NextRequest) {
  if (!isFromThisSite(request)) return problemResponse("other-site", 403);
  const site = siteAddress(request.headers.get("host"));
  if (!site) return problemResponse("no-address", 503);

  const body = await readBody(request);
  if (!body) return problemResponse("not-allowed", 400);

  const headers = new Headers({ "cache-control": "no-store" });
  const session = await openSession(request, headers);
  if (!session) return problemResponse("no-secret", 503);

  // A nonce is good for one try, whatever comes out of it.
  const { signingIn } = session;
  delete session.signingIn;
  if (!signingIn || signingIn.until < Date.now()) return problemResponse("too-late", 401);

  const signedIn = await checkSignIn({ ...body, nonce: signingIn.nonce, site }).catch(() => null);
  if (signedIn) session.signedIn = signedIn;
  await session.save();
  return signedIn
    ? Response.json({ address: signedIn.address }, { headers })
    : Response.json({ problem: "bad-signature" }, { status: 401, headers });
}

export async function DELETE(request: NextRequest) {
  if (!isFromThisSite(request)) return problemResponse("other-site", 403);
  const headers = new Headers({ "cache-control": "no-store" });
  const session = await openSession(request, headers);
  session?.destroy();
  return Response.json({ address: null }, { headers });
}

async function readBody(request: NextRequest): Promise<{ message: string; signature: string } | null> {
  const text = await request.text();
  if (Buffer.byteLength(text) > MAX_BODY_BYTES) return null;
  try {
    const { message, signature } = JSON.parse(text) as Record<string, unknown>;
    return typeof message === "string" && typeof signature === "string" ? { message, signature } : null;
  } catch {
    return null;
  }
}
