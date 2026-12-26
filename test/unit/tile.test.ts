import { type Address, getAddress, keccak256, stringToHex } from "viem";
import { describe, expect, it } from "vitest";
import { tileFor, tileSvg } from "@/wallet/tile";

const addressNumber = (number: number): Address => getAddress(keccak256(stringToHex(`address ${number}`)).slice(0, 42));
const mai: Address = "0x9f91DA9b434813122606F5E8961296a80622dA61";

/** WCAG contrast between two hex colours. */
function contrast(a: string, b: string) {
  const luminance = (hex: string) => {
    const [r, g, blue] = [1, 3, 5].map((start) => {
      const channel = parseInt(hex.slice(start, start + 2), 16) / 255;
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * blue;
  };
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

describe("tiles", () => {
  it("draws the same tile for the same address, whatever its capitals", () => {
    expect(tileSvg(tileFor(mai.toLowerCase() as Address))).toBe(tileSvg(tileFor(mai)));
  });

  it("draws another tile when a single character in the middle changes", () => {
    const other = mai.toLowerCase().replace("4348", "4349") as Address;
    expect(tileSvg(tileFor(other))).not.toBe(tileSvg(tileFor(mai)));
  });

  it("rarely repeats itself", () => {
    const drawings = new Set(Array.from({ length: 5_000 }, (_, index) => tileSvg(tileFor(addressNumber(index)))));
    expect(drawings.size).toBeGreaterThan(4_950);
  });

  it("gives every address colours that can be read", () => {
    const looks = new Map(Array.from({ length: 200 }, (_, index) => tileFor(addressNumber(index))).map((tile) => [tile.wall, tile.ink]));
    expect(looks.size).toBe(8);
    for (const [wall, ink] of looks) {
      expect(contrast(ink, wall), `${ink} on ${wall}`).toBeGreaterThan(5.5);
      expect(contrast(ink, "#ffffff"), `${ink} on white`).toBeGreaterThan(7);
    }
  });
});
