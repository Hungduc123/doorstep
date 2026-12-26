import { useHouse } from "@/state/use-house";
import { problemOf } from "@/state/use-reading";
import { formatMoney } from "@/wallet/amount";
import { networkById, networks } from "@/wallet/networks";
import { showSmall } from "@/wallet/sent";
import { type Token, tokenKey } from "@/wallet/token";
import { ChevronIcon } from "./icons";
import { Notice } from "./notice";
import { ReadProblem } from "./read-problem";
import { LoadingRows, Row, Rows } from "./row";
import { Switch } from "./switch";
import { TokenLine } from "./token-line";
import styles from "./token-panel.module.css";

export function TokenPanel() {
  const { tokensQuery, listed, withSmall, form, startSending } = useHouse();
  const { data, error, isPending, refetch } = tokensQuery;
  const { priced, test, unpriced, small, total } = listed;

  const rows = (tokens: readonly Token[]) => (
    <Rows>
      {tokens.map((token) => (
        <Row
          key={tokenKey(token)}
          isPicked={form.token !== null && tokenKey(form.token) === tokenKey(token)}
          onPick={() => startSending({ token })}
        >
          <TokenLine token={token} />
        </Row>
      ))}
    </Rows>
  );

  if (isPending) return <LoadingRows>Loading your tokens</LoadingRows>;
  if (!data) {
    return <ReadProblem what="Your tokens" problem={problemOf(error) ?? "unreachable"} onRetry={() => refetch()} />;
  }
  const missing = data.unavailable.map((id) => networkById(id).name).join(", ");

  return (
    <section aria-label="Tokens">
      <div className={styles.head}>
        <p className={styles.total}>
          <span className="visually-hidden">Together worth </span>
          {formatMoney(total)}
        </p>
        <Switch checked={withSmall} onChange={(checked) => showSmall.set(() => checked)}>
          Show under $0.01
        </Switch>
      </div>

      {error && (
        <Notice level="note" title="These balances may be out of date">
          <p>The last update did not get through.</p>
        </Notice>
      )}
      {missing && (
        <Notice level="note" title={`${missing} did not answer`}>
          <p>Tokens there are missing from this list.</p>
        </Notice>
      )}
      {(error || missing) && (
        <button type="button" className={`button-outline ${styles.again}`} onClick={() => refetch()}>
          Try again
        </button>
      )}
      {data.tokens.length === 0 && (
        <p className={styles.empty}>
          This address has no tokens on {networks.map((network) => network.name).join(", ")}.
        </p>
      )}

      {priced.length > 0 && rows(priced)}
      {!withSmall && small.length > 0 && (
        <p className={styles.hidden}>
          {small.length === 1 ? "1 token is" : `${small.length} tokens are`} worth less than $0.01 and not shown.
        </p>
      )}
      {test.length > 0 && (
        <>
          <h3 className={styles.group}>Test networks</h3>
          {rows(test)}
        </>
      )}
      {unpriced.length > 0 && (
        <details className={styles.unpriced}>
          <summary>
            {unpriced.length} without a price <ChevronIcon />
          </summary>
          <p>Anyone can put a token in your wallet, under any name. Without a price it is most likely spam.</p>
          {rows(unpriced)}
        </details>
      )}
    </section>
  );
}
