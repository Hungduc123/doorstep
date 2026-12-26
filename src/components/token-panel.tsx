import { useHouse } from "@/state/use-house";
import { problemOf } from "@/state/use-reading";
import { formatMoney } from "@/wallet/amount";
import { isTestNetwork, namesOf } from "@/wallet/networks";
import { showSmall } from "@/wallet/sent";
import { type Token, tokenKey } from "@/wallet/token";
import { Fold } from "./fold";
import { CONNECT, NothingInView } from "./nothing-in-view";
import { Notice } from "./notice";
import { PanelHead } from "./panel-head";
import styles from "./panel.module.css";
import { ReadProblem } from "./read-problem";
import { LoadingRows, Row, Rows } from "./row";
import { Switch } from "./switch";
import { TokenLine } from "./token-line";

export function TokenPanel() {
  const { open, tokensQuery, network, inView, missingKinds, listed, withSmall, form, startSending } = useHouse();
  const { data, error, isPending, isPlaceholderData, refetch } = tokensQuery;
  const { priced, test, unpriced, small, total } = listed;
  const missing = data?.unavailable.filter((id) => inView.includes(id)) ?? [];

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

  const isEmpty = [priced, test, unpriced, small].every((list) => list.length === 0);
  const offerSolana = network === null && missingKinds.includes("solana") && open.accounts !== null;
  return (
    <section aria-label="Tokens">
      <PanelHead>
        {data && inView.length > 0 && (
          <p className={styles.total}>
            {network !== null && isTestNetwork(network) ? (
              "Test tokens"
            ) : (
              <>
                <span className="visually-hidden">Together worth </span>
                {formatMoney(total)}
              </>
            )}
          </p>
        )}
      </PanelHead>

      {inView.length === 0 ? (
        <NothingInView />
      ) : isPending || (isPlaceholderData && isEmpty) ? (
        // Right after a network was switched on, there are only the tokens on the others.
        <LoadingRows>Loading your tokens</LoadingRows>
      ) : !data ? (
        <ReadProblem what="Your tokens" problem={problemOf(error) ?? "unreachable"} onRetry={() => refetch()} />
      ) : (
        <>
          {error && (
            <Notice level="note" title="These balances may be out of date">
              <p>The last update did not get through.</p>
            </Notice>
          )}
          {missing.length > 0 && (
            <Notice level="note" title={`${namesOf(missing)} did not answer`}>
              <p>Tokens there are missing from this list.</p>
            </Notice>
          )}
          {(error || missing.length > 0) && (
            <button type="button" className={`button-outline ${styles.again}`} onClick={() => refetch()}>
              Try again
            </button>
          )}
          {isEmpty && missing.length < inView.length && <p className={styles.empty}>You have no tokens on {namesOf(inView)}.</p>}

          {priced.length > 0 && rows(priced)}
          {small.length > 0 && (
            <div className={styles.small}>
              <Switch checked={withSmall} onChange={(checked) => showSmall.set(() => checked)}>
                {`Show ${small.length} worth less than $0.01`}
              </Switch>
            </div>
          )}
          {test.length > 0 && (
            <>
              {network === null && <h3 className={styles.group}>Test networks</h3>}
              {rows(test)}
            </>
          )}
          {unpriced.length > 0 && (
            <Fold
              title={`${unpriced.length} without a price`}
              why="Anyone can put a token in your wallet, under any name. Without a price it is most likely spam."
            >
              {rows(unpriced)}
            </Fold>
          )}
          {offerSolana && (
            <div className={styles.offer}>
              <p>Your tokens on Solana are not here yet.</p>
              <button type="button" className="button-outline" onClick={() => open.accounts!.add("solana")}>
                {CONNECT.solana}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
