/**
 * The only places a picture of an NFT may come from. All of them belong to
 * Alchemy, which keeps a copy of every picture. The original can be on any site,
 * and that site would learn who looks at it.
 */
export const PICTURE_SOURCES = [
  "https://nft2-cdn.alchemy.com/",
  "https://nft-cdn.alchemy.com/",
  "https://res.cloudinary.com/alchemyapi/",
];

/** Repeats the address if it is one we accept, and drops everything else. */
export function readPicture(address: unknown): string | null {
  const url = typeof address === "string" && address.length < 2_000 ? URL.parse(address) : null;
  return url && !url.search && PICTURE_SOURCES.some((source) => url.href.startsWith(source)) ? url.href : null;
}
