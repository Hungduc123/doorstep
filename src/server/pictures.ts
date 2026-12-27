import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { setTimeout } from "node:timers/promises";
import type { Picture } from "@/wallet/nft";
import { OWN_PICTURES } from "@/wallet/picture";
import { sessionSecret } from "./site";

/**
 * Pictures of NFTs on Solana can be on any site, and that site would learn who
 * looks at them. So this server fetches them. It only does that for addresses
 * that it has sealed itself, or anybody could use it to fetch what they like.
 */
type Source = {
  /** "page": the address leads to a description that says where the picture is. */
  of: "picture" | "page";
  from: string;
};

const LONGEST_ADDRESS = 1_500;
const MAX_HOPS = 4;
/** Some of these places are slow, and the picture may only come after the page about it. */
const TIMEOUT = 25_000;
const NEXT_PLACE_AFTER = 2_000;
const MAX_PICTURE_BYTES = 12 * 1024 * 1024;
const MAX_PAGE_BYTES = 256 * 1024;
const ENOUGH_TO_TELL = 16;
const A_WEEK = 7 * 24 * 60 * 60;

/** Where our own page finds the picture. Null if there is none that we would fetch. */
export function sealPicture(picture: unknown, page?: unknown): Picture | null {
  const direct = webAddress(picture);
  const from = direct ?? webAddress(page);
  const secret = sessionSecret();
  if (!from || !secret) return null;
  const source: Source = { of: direct ? "picture" : "page", from: from.href };
  const address = `${OWN_PICTURES}${new URLSearchParams({ ...source, seal: sealOf(source, secret).toString("base64url") })}`;
  return { small: address, large: address };
}

export function openSeal(query: URLSearchParams): Source | null {
  const [of, from, seal] = ["of", "from", "seal"].map((name) => query.get(name));
  const secret = sessionSecret();
  if ((of !== "picture" && of !== "page") || !from || !seal || !secret) return null;
  const [given, right] = [Buffer.from(seal, "base64url"), sealOf({ of, from }, secret)];
  return given.length === right.length && timingSafeEqual(given, right) ? { of, from } : null;
}

/** The first words keep this apart from everything else that the secret is used for. */
const sealOf = ({ of, from }: Source, secret: string) => createHmac("sha256", secret).update(`doorstep picture\n${of}\n${from}`).digest();

/** Files that belong to nobody in particular have addresses of their own kind. These sites hand them out. */
const DOORS: [RegExp, string][] = [
  [/^ipfs:\/\/(ipfs\/)?/i, "https://ipfs.io/ipfs/"],
  [/^ar:\/\//i, "https://arweave.net/"],
  [/^http:\/\//i, "https://"],
];

/**
 * Whoever made an NFT wrote its addresses, so they could point into the network
 * that this server is in. Only public names with a real certificate are fetched.
 */
export function webAddress(text: unknown): URL | null {
  if (typeof text !== "string" || text.length > LONGEST_ADDRESS) return null;
  const url = URL.parse(DOORS.reduce((address, [start, door]) => address.replace(start, door), text.trim()));
  if (!url || url.protocol !== "https:" || url.port || url.username || url.password) return null;
  const isName = /^([a-z0-9_-]+\.)+[a-z][a-z0-9-]*$/i.test(url.hostname);
  return isName && !/\.(localhost|local|internal|lan|home|arpa|test|example|invalid)$/i.test(url.hostname) ? url : null;
}

/** A file on IPFS or Arweave is the same everywhere, so when one door is closed or slow, another may be open. */
export function placesOf(address: URL): URL[] {
  const { hostname, pathname, search } = address;
  const [, inHost] = /^([a-z0-9]{40,})\.ipfs\./.exec(hostname) ?? [];
  const [, inPath] = /^\/ipfs\/([a-z0-9]{40,}.*)$/i.exec(pathname) ?? [];
  const file = inHost ? `${inHost}${pathname}` : inPath;
  if (file) return [URL.parse(`https://ipfs.filebase.io/ipfs/${file}${search}`)!, address];
  if (/(^|\.)arweave\.net$/.test(hostname)) return [address, URL.parse(`https://ar-io.dev${pathname}${search}`)!];
  return [address];
}

/** The picture as an answer for the browser. Null if it is missing, too large or something else. */
export async function fetchPicture({ of, from }: Source): Promise<Response | null> {
  const signal = AbortSignal.timeout(TIMEOUT);
  const read = async (address: URL | null, accept: string) => {
    const body = address && (await open(address, accept, signal));
    return body ? openFile(body) : null;
  };
  try {
    const first = await read(webAddress(from), of === "page" ? "application/json,image/*" : PICTURES);
    // Some makers give the picture where the page about it should be.
    if (!first || first.type || of === "picture") return first && toAnswer(first);
    const page = JSON.parse(await readPage(first)) as { image?: unknown } | null;
    const picture = await read(webAddress(page?.image), PICTURES);
    return picture && toAnswer(picture);
  } catch {
    return null;
  }
}

const PICTURES = "image/avif,image/webp,image/png,image/jpeg,image/gif";

/** Takes the first place that has it. The next one is asked when those before are slow, or say no. */
async function open(address: URL, accept: string, signal: AbortSignal): Promise<ReadableStream<Uint8Array> | null> {
  const asked: { own: AbortController; answer: Promise<{ own: AbortController; body: ReadableStream<Uint8Array> }> }[] = [];
  const first = () => Promise.any(asked.map(({ answer }) => answer)).catch(() => null);
  for (const place of placesOf(address)) {
    const own = new AbortController();
    const answer = follow(place, accept, AbortSignal.any([signal, own.signal])).then((body) => {
      if (!body) throw new Error("It is not here.");
      return { own, body };
    });
    asked.push({ own, answer });
    if (await Promise.race([first(), setTimeout(NEXT_PLACE_AFTER, null)])) break;
  }
  const found = await first();
  for (const { own } of asked) if (own !== found?.own) own.abort();
  return found && found.body;
}

/** Every step of a redirect has to be an address that we would fetch. */
async function follow(address: URL, accept: string, signal: AbortSignal): Promise<ReadableStream<Uint8Array> | null> {
  let next: URL | null = address;
  for (let hop = 0; next && hop < MAX_HOPS; hop++) {
    const response: Response = await fetch(next, { headers: { accept }, redirect: "manual", signal, cache: "no-store" });
    if (response.ok) return response.body;
    await response.body?.cancel();
    const location = response.status >= 300 && response.status < 400 ? response.headers.get("location") : null;
    next = location ? webAddress(URL.parse(location, next)?.href) : null;
  }
  return null;
}

/**
 * The first bytes say what it is, whatever the other site claims. SVG is not on
 * the list, because it can carry a script.
 */
export function kindOfPicture(bytes: Uint8Array): string | null {
  const start = Buffer.from(bytes.subarray(0, ENOUGH_TO_TELL)).toString("latin1");
  if (start.startsWith("\x89PNG\r\n")) return "image/png";
  if (start.startsWith("\xff\xd8\xff")) return "image/jpeg";
  if (/^GIF8[79]a/.test(start)) return "image/gif";
  if (/^RIFF[^]{4}WEBP/.test(start)) return "image/webp";
  if (/^[^]{4}ftypavi[fs]/.test(start)) return "image/avif";
  return null;
}

type File = { type: string | null; start: Uint8Array; rest: ReadableStreamDefaultReader<Uint8Array> };

/** Reads just enough to know what it is. */
async function openFile(body: ReadableStream<Uint8Array>): Promise<File> {
  const rest = body.getReader();
  let start: Uint8Array = new Uint8Array();
  while (start.length < ENOUGH_TO_TELL) {
    const { done, value } = await rest.read();
    if (done) break;
    start = Buffer.concat([start, value]);
  }
  return { type: kindOfPicture(start), start, rest };
}

async function readPage({ start, rest }: File): Promise<string> {
  const parts = [start];
  let size = start.length;
  for (let next = await rest.read(); !next.done; next = await rest.read()) {
    size += next.value.length;
    if (size > MAX_PAGE_BYTES) {
      await rest.cancel();
      throw new Error("This page is too large.");
    }
    parts.push(next.value);
  }
  return Buffer.concat(parts).toString("utf8");
}

async function toAnswer({ type, start, rest }: File): Promise<Response | null> {
  if (!type) {
    await rest.cancel();
    return null;
  }
  let size = start.length;
  const body = new ReadableStream<Uint8Array>({
    start: (out) => out.enqueue(start),
    async pull(out) {
      const { done, value } = await rest.read();
      if (done) return out.close();
      size += value.length;
      if (size <= MAX_PICTURE_BYTES) return out.enqueue(value);
      out.error(new Error("This picture is too large."));
      await rest.cancel();
    },
    cancel: (reason) => rest.cancel(reason),
  });
  return new Response(body, {
    headers: {
      "content-type": type,
      "cache-control": `private, max-age=${A_WEEK}, immutable`,
      // If somebody opens it by itself, it still is nothing but a picture.
      "content-security-policy": "default-src 'none'; sandbox",
    },
  });
}
