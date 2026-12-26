import { type NextRequest, NextResponse } from "next/server";

/** What AppKit talks to: its list of wallets, and the WalletConnect network that reaches wallets on a phone. */
const REOWN = [
  "https://api.web3modal.org",
  "https://rpc.walletconnect.org",
  "https://pulse.walletconnect.org",
  "https://relay.walletconnect.org",
  "wss://relay.walletconnect.org",
  "https://keys.walletconnect.org",
  "https://verify.walletconnect.org",
  "https://echo.walletconnect.com",
];
/** Hidden pages of its own: one checks that a wallet is not opened by a fake site, one is for email and social login. */
const REOWN_FRAMES = [
  "https://verify.walletconnect.org",
  "https://verify.walletconnect.com",
  "https://secure.walletconnect.org",
  "https://secure.walletconnect.com",
];

/**
 * What this page may load and talk to. A wallet page is worth attacking: with
 * this in place, a script that sneaks in does not run.
 *
 * It is the same on every page, because the browser keeps the policy of the page
 * it loaded first. AppKit adds its own <style> elements and shows icons that
 * wallets host themselves, so styles and pictures are less strict than scripts.
 */
export function proxy(request: NextRequest) {
  const isDev = process.env.NODE_ENV === "development";
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const policy = [
    "default-src 'none'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self' https://fonts.reown.com",
    "img-src 'self' data: blob: https:",
    `connect-src 'self' ${REOWN.join(" ")}${isDev ? " ws:" : ""}`,
    `frame-src ${REOWN_FRAMES.join(" ")}`,
    "manifest-src 'self'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");

  const headers = new Headers(request.headers);
  headers.set("content-security-policy", policy);
  const response = NextResponse.next({ request: { headers } });
  response.headers.set("content-security-policy", policy);
  return response;
}

export const config = {
  matcher: [{ source: "/((?!api|_next/static|_next/image|icon.svg|apple-icon.png|opengraph-image.png|floor.svg).*)" }],
};
