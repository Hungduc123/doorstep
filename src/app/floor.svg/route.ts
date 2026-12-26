import { type Address, keccak256, numberToHex } from "viem";
import { TILE_UNITS, tileFor, tileMarkup } from "@/wallet/tile";

/** The floor of the first page: every tile belongs to another address. Drawn once, when the app is built. */
export const dynamic = "force-static";

const COLUMNS = 12;
const ROWS = 8;

export function GET() {
  const tiles = Array.from({ length: COLUMNS * ROWS }, (_, index) => {
    const address = keccak256(numberToHex(index, { size: 32 })).slice(0, 42) as Address;
    const place = `${(index % COLUMNS) * TILE_UNITS} ${Math.floor(index / COLUMNS) * TILE_UNITS}`;
    return `<g transform="translate(${place})">${tileMarkup(tileFor(address))}</g>`;
  });
  const size = `${COLUMNS * TILE_UNITS} ${ROWS * TILE_UNITS}`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size}">${tiles.join("")}</svg>`;
  return new Response(svg, { headers: { "content-type": "image/svg+xml" } });
}
