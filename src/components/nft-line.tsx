import { networkById } from "@/wallet/networks";
import { contractAsToken, type Nft } from "@/wallet/nft";
import { TransferMark } from "./token-mark";
import { Unseen } from "./token-line";
import styles from "./token-line.module.css";
import { formatCount } from "./words";

/** An NFT in the form that sends it. It looks like the line of a token, with a larger picture. */
export function NftLine({ nft }: { nft: Nft }) {
  return (
    <span className={styles.line}>
      <TransferMark transfer={{ token: contractAsToken(nft), nft }} size="large" />
      <span className={styles.names} translate="no">
        <span className={styles.symbol}>{nft.name} </span>
        <span className={styles.soft}>
          {nft.collection} on {networkById(nft.chainId).name}
        </span>
      </span>
      {nft.balance !== "1" && (
        <span className={styles.numbers}>
          <Unseen>You have </Unseen>
          <span className={styles.amount}>
            <span aria-hidden="true">×</span>
            {formatCount(nft.balance)}
          </span>
        </span>
      )}
    </span>
  );
}
