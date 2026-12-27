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

/** For Solana there often is no copy. This site then fetches the original itself, if the server has sealed the address. */
export const OWN_PICTURES = "/api/picture?";

/** Repeats the address if it is one we accept, and drops everything else. */
export function readPicture(address: unknown): string | null {
  if (typeof address === "string" && address.length < 8_000 && address.startsWith(OWN_PICTURES)) return address;
  const url = typeof address === "string" && address.length < 2_000 ? URL.parse(address) : null;
  return url && !url.search && PICTURE_SOURCES.some((source) => url.href.startsWith(source)) ? url.href : null;
}
