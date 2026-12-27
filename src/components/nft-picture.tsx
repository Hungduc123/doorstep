import Image from "next/image";
import { useState } from "react";
import { picturesOf } from "@/icons";
import type { Nft, NftRef } from "@/wallet/nft";
import { OWN_PICTURES } from "@/wallet/picture";
import styles from "./nft-picture.module.css";

type Props = { nft: NftRef & Pick<Nft, "name" | "picture">; size: "tiny" | "small" | "large" };

/**
 * It fills whatever it is in. The name is always next to it as text, so screen
 * readers skip this. Give it a key, or it remembers that another one did not load.
 */
export function NftPicture({ nft, size }: Props) {
  const [failed, setFailed] = useState(0);
  const source = picturesOf(nft, size === "large" ? "large" : "small")[failed];
  if (!source) {
    return (
      <span className={`${styles.picture} ${styles.words}`} data-size={size} aria-hidden="true">
        {size === "tiny" ? Array.from(nft.name)[0]?.toUpperCase() : nft.name}
      </span>
    );
  }
  // This server already fetched it, and only the browser that asks has the session to see it.
  const isOwn = typeof source === "string" && source.startsWith(OWN_PICTURES);
  const width = { tiny: 40, small: 144, large: 288 }[size];
  return (
    <Image
      key={failed}
      className={styles.picture}
      src={source}
      alt=""
      width={width}
      height={width}
      unoptimized={isOwn}
      onError={() => setFailed(failed + 1)}
    />
  );
}
