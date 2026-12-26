import Image from "next/image";
import { useState } from "react";
import { logoOf, networkIcons } from "@/icons";
import { isTestNetwork } from "@/wallet/networks";
import { type Token, tokenKey } from "@/wallet/token";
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
      <Image
        className={styles.network}
        data-test={isTestNetwork(token.chainId) || undefined}
        src={networkIcons[token.chainId]}
        alt=""
      />
    </span>
  );
}

function Logo({ token }: Pick<Props, "token">) {
  const [missing, setMissing] = useState(false);
  const logo = logoOf(token);
  if (!logo || missing) {
    return <span className={`${styles.logo} ${styles.letter}`}>{Array.from(token.symbol)[0]?.toUpperCase()}</span>;
  }
  return <Image className={styles.logo} src={logo} alt="" width={40} height={40} onError={() => setMissing(true)} />;
}
