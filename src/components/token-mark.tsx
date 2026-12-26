import Image from "next/image";
import { useState } from "react";
import { logoOf, networkIcons } from "@/icons";
import type { Transfer } from "@/wallet/history";
import { isTestNetwork, type NetworkId } from "@/wallet/networks";
import { nftIn, nftKey } from "@/wallet/nft";
import { type Token, tokenKey } from "@/wallet/token";
import { NftPicture } from "./nft-picture";
import styles from "./token-mark.module.css";

type Props = {
  token: Pick<Token, "chainId" | "address" | "symbol" | "logo">;
  size?: "small" | "medium";
};

/**
 * The logo of a token, with the icon of its network on the corner. The same USDC
 * on two networks is two different things, so the two always go together. The
 * text next to it says the same in words, and screen readers skip this.
 */
export function TokenMark({ token, size = "medium" }: Props) {
  return (
    <span className={styles.mark} data-size={size} aria-hidden="true">
      <Logo key={tokenKey(token)} token={token} />
      <Network id={token.chainId} />
    </span>
  );
}

/** What moved in a transfer: the logo of a token, or the picture of an NFT. */
export function TransferMark({ transfer, size = "medium" }: { transfer: Pick<Transfer, "token" | "nft">; size?: "medium" | "large" }) {
  const nft = nftIn(transfer);
  if (!nft) return <TokenMark token={transfer.token} />;
  return (
    <span className={styles.mark} data-size={size} data-square aria-hidden="true">
      <span className={styles.logo}>
        <NftPicture key={nftKey(nft)} nft={nft} size={size === "large" ? "small" : "tiny"} />
      </span>
      <Network id={nft.chainId} />
    </span>
  );
}

const Network = ({ id }: { id: NetworkId }) => (
  <Image className={styles.network} data-test={isTestNetwork(id) || undefined} src={networkIcons[id]} alt="" />
);

function Logo({ token }: Pick<Props, "token">) {
  const [missing, setMissing] = useState(false);
  const logo = logoOf(token);
  if (!logo || missing) {
    return <span className={`${styles.logo} ${styles.letter}`}>{Array.from(token.symbol)[0]?.toUpperCase()}</span>;
  }
  return <Image className={styles.logo} src={logo} alt="" width={40} height={40} onError={() => setMissing(true)} />;
}
