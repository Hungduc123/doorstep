import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/picture/route";
import { kindOfPicture, openSeal, placesOf, sealPicture, webAddress } from "@/server/pictures";
import type { SolanaAddress } from "@/wallet/address";
import { cookieOf, requestFrom, SECRET } from "../support/session";

const ME = "EfnWYCroPXr49sT9FZ795EVb2bPNWWU3vfTrPPeejjPw" as SolanaAddress;
const PICTURE = "https://kites.example.com/1.png";
const PAGE = "https://kites.example.com/1.json";
const png = Buffer.concat([Buffer.from("\x89PNG\r\n\x1a\n", "latin1"), Buffer.alloc(5_000, 7)]);
const FILE = "bafkreiai6ujijj5yzeoaio7dcsjh7kmoyslrzp7yygwcyvswc6lpq3z42a";

beforeEach(() => vi.stubEnv("SESSION_SECRET", SECRET));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const queryOf = (picture: string | null | undefined) => new URLSearchParams(picture!.split("?")[1]);

describe("which pictures the server fetches", () => {
  it("are only those that it has sealed itself", () => {
    const query = queryOf(sealPicture(PICTURE)?.small);
    expect(openSeal(query)).toEqual({ of: "picture", from: PICTURE });
    for (const [name, value] of [["from", "https://other.example.com/1.png"], ["of", "page"], ["of", "file"], ["seal", ""], ["seal", "AAAA"]]) {
      const changed = new URLSearchParams(query);
      changed.set(name, value);
      expect(openSeal(changed), name).toBeNull();
    }
    vi.stubEnv("SESSION_SECRET", `${SECRET}-of-another-site`);
    expect(openSeal(query)).toBeNull();
  });

  it("can also be behind the page about an NFT", () => {
    expect(openSeal(queryOf(sealPicture(undefined, PAGE)?.large))).toEqual({ of: "page", from: PAGE });
    expect(openSeal(queryOf(sealPicture("data:image/png;base64,AAAA", PAGE)?.large))).toEqual({ of: "page", from: PAGE });
    expect([sealPicture(null), sealPicture("", ""), sealPicture("nonsense", 7)]).toEqual([null, null, null]);
  });

  it("have a public name", () => {
    expect(webAddress("ipfs://ipfs/Qm1/2.png")?.href).toBe("https://ipfs.io/ipfs/Qm1/2.png");
    expect(webAddress("ar://abc")?.href).toBe("https://arweave.net/abc");
    expect(webAddress("http://kites.example.com/1.png")?.href).toBe(PICTURE);
    for (const address of [
      "https://localhost/1",
      "https://127.0.0.1/1",
      "https://2130706433/1",
      "https://0x7f.1/1",
      "https://[::1]/1",
      "https://169.254.169.254/latest",
      "https://printer.local/1",
      "https://db.internal/1",
      "https://intranet/1",
      "https://kites.example.com:8443/1",
      "https://me:secret@kites.example.com/1",
      "ftp://kites.example.com/1",
      "file:///etc/passwd",
      `https://kites.example.com/${"1".repeat(2_000)}`,
      null,
      {},
    ]) {
      expect(webAddress(address), String(address)).toBeNull();
    }
  });

  it("are looked for at two places when they are files that everybody can keep", () => {
    const places = (address: string) => placesOf(new URL(address)).map(({ href }) => href);
    expect(places(`https://slow.example.com/ipfs/${FILE}/1.png?ext=png`)).toEqual([
      `https://ipfs.filebase.io/ipfs/${FILE}/1.png?ext=png`,
      `https://slow.example.com/ipfs/${FILE}/1.png?ext=png`,
    ]);
    expect(places(`https://${FILE}.ipfs.slow.example.com/1.png`)[0]).toBe(`https://ipfs.filebase.io/ipfs/${FILE}/1.png`);
    expect(places("https://arweave.net/abc")).toEqual(["https://arweave.net/abc", "https://ar-io.dev/abc"]);
    expect(places(PICTURE)).toEqual([PICTURE]);
  });

  it("are pictures, whatever they are called", () => {
    const start = (text: string) => kindOfPicture(Buffer.from(text, "latin1"));
    expect(kindOfPicture(png)).toBe("image/png");
    expect(start("\xff\xd8\xff\xe0")).toBe("image/jpeg");
    expect(start("GIF89a..........")).toBe("image/gif");
    expect(start("RIFF\x01\x02\x03\x04WEBPVP8 ")).toBe("image/webp");
    expect(start("\0\0\0\x1cftypavif....")).toBe("image/avif");
    for (const text of ["", "<svg xmlns=", "<!doctype html>", "\0\0\0\x1cftypisom....", "RIFF\x01\x02\x03\x04WAVEfmt "]) expect(start(text), text).toBeNull();
  });
});

describe("GET /api/picture", () => {
  type Reply = { status?: number; location?: string; body?: BodyInit };
  let asked: string[];
  let answers: Record<string, Reply>;

  beforeEach(() => {
    asked = [];
    answers = { [PICTURE]: { body: png }, [PAGE]: { body: JSON.stringify({ image: PICTURE }) } };
    vi.stubGlobal("fetch", async (url: URL, { redirect }: RequestInit) => {
      expect(redirect).toBe("manual");
      asked.push(url.href);
      const { status = 200, location, body = null } = answers[url.href] ?? { status: 404 };
      return new Response(body, { status, headers: location ? { location } : {} });
    });
  });

  const get = async (address: string, headers: Record<string, string> = {}, cookie?: string) =>
    GET(requestFrom(address, cookie ?? (await cookieOf(ME)), { headers }));
  const show = (picture?: string, page?: string) => get(sealPicture(picture, page)!.large);

  it("shows a picture to whoever is signed in", async () => {
    const response = await show(PICTURE);
    expect([response.status, response.headers.get("content-type")]).toEqual([200, "image/png"]);
    expect(response.headers.get("cache-control")).toContain("private");
    expect(response.headers.get("content-security-policy")).toBe("default-src 'none'; sandbox");
    expect(Buffer.from(await response.arrayBuffer()).equals(png)).toBe(true);
  });

  it("finds the picture behind a page, or takes the page if that is the picture", async () => {
    expect((await show(undefined, PAGE)).status).toBe(200);
    expect(asked).toEqual([PAGE, PICTURE]);
    answers[PAGE] = { body: png };
    expect((await show(undefined, PAGE)).status).toBe(200);
    for (const body of ["{}", "null", "not json", JSON.stringify({ image: "https://localhost/1.png" }), "x".repeat(300 * 1024)]) {
      answers[PAGE] = { body };
      expect((await show(undefined, PAGE)).status, body.slice(0, 20)).toBe(404);
    }
    expect(asked).not.toContain("https://localhost/1.png");
  });

  it("follows a site that sends it on, but never into a private network", async () => {
    answers["https://old.example.com/1.png"] = { status: 302, location: "https://kites.example.com/1.png" };
    expect((await show("https://old.example.com/1.png")).status).toBe(200);
    answers["https://old.example.com/1.png"] = { status: 302, location: "https://127.0.0.1/1.png" };
    expect((await show("https://old.example.com/1.png")).status).toBe(404);
    answers["https://old.example.com/1.png"] = { status: 302, location: "/1.png" };
    expect((await show("https://old.example.com/1.png")).status).toBe(404);
    expect(asked.filter((address) => address.includes("127.0.0.1"))).toEqual([]);
    // It ends, even if the site never stops.
    expect(asked.length).toBeLessThan(12);
  });

  it("asks the next place at once when one does not have it", async () => {
    answers[`https://slow.example.com/ipfs/${FILE}`] = { body: png };
    const start = Date.now();
    expect((await show(`https://slow.example.com/ipfs/${FILE}`)).status).toBe(200);
    expect(Date.now() - start).toBeLessThan(1_000);
  });

  it("shows nothing that is no picture, and stops when one is too large", async () => {
    answers[PICTURE] = { body: "<svg xmlns='http://www.w3.org/2000/svg'><script/></svg>" };
    expect((await show(PICTURE)).status).toBe(404);
    const endless = new ReadableStream({ pull: (out) => out.enqueue(Buffer.concat([png, Buffer.alloc(1024 * 1024)])) });
    answers[PICTURE] = { body: endless };
    await expect((await show(PICTURE)).arrayBuffer()).rejects.toThrow("too large");
  });

  it("answers nobody else", async () => {
    const { large } = sealPicture(PICTURE)!;
    expect((await get(large, { "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect((await get(large, {}, "doorstep=nonsense")).status).toBe(401);
    expect((await get(large.replace("1.png", "2.png"))).status).toBe(403);
    expect((await get("/api/picture")).status).toBe(403);
    expect(asked).toEqual([]);
  });
});
