import type { CSSProperties } from "react";
import type { Address } from "viem";
import { BARE_TILE, COIN_TILE, type Tile as TileDrawing, tileFor, tileSvg } from "@/wallet/tile";
import styles from "./tile.module.css";

/** Custom properties that a floor hands to everything standing on it. */
export type Look = CSSProperties & { "--tile-image": string; "--ink": string; "--wall": string };

const lookOf = (tile: TileDrawing): Look => ({
  "--tile-image": `url("data:image/svg+xml,${encodeURIComponent(tileSvg(tile))}")`,
  "--ink": tile.ink,
  "--wall": tile.wall,
});

const looks = new Map<Address, Look>();
const coinLook = lookOf(COIN_TILE);

/** For a place that has no address yet. */
export const bareLook = lookOf(BARE_TILE);

export function lookFor(address: Address): Look {
  const known = looks.get(address);
  if (known) return known;
  const look = lookOf(tileFor(address));
  looks.set(address, look);
  return look;
}

/** One tile. It repeats what the text next to it says, so screen readers skip it. */
export function Tile({ address, size = "medium" }: { address: Address | null; size?: "small" | "medium" | "large" }) {
  const { "--tile-image": image } = address ? lookFor(address) : coinLook;
  return <span className={styles.tile} data-size={size} style={{ "--tile-image": image } as CSSProperties} aria-hidden="true" />;
}
