import { formatAmount, formatMoney } from "@/wallet/amount";
import { isTestNetwork, networkById } from "@/wallet/networks";
import { type Token, valueOf } from "@/wallet/token";
import styles from "./token-line.module.css";
import { TokenMark } from "./token-mark";

/** Words that make a row of columns into a sentence when it is read out loud. */
export const Unseen = ({ children }: { children: string }) => <span className="visually-hidden">{children}</span>;

/** A token as it looks everywhere: in the list on the left, and in the form on the right. */
export function TokenLine({ token }: { token: Token }) {
  const value = valueOf(token);
  return (
    <span className={styles.line}>
      <TokenMark token={token} />
      <span className={styles.names} translate="no">
        <span className={styles.symbol}>{token.symbol} </span>
        <span className={styles.soft}>
          {token.name} on {networkById(token.chainId).name}
        </span>
      </span>
      <Unseen>You have</Unseen>
      <span className={styles.numbers}>
        <span className={styles.amount}>{formatAmount(token.balance, token.decimals)}</span>
        {value !== null ? (
          <span className={styles.soft}>
            <Unseen>worth </Unseen>
            {formatMoney(value)}
          </span>
        ) : (
          !isTestNetwork(token.chainId) && <span className={styles.soft}>No price</span>
        )}
      </span>
    </span>
  );
}
