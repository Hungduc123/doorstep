import type { ReactNode } from "react";
import type { TokensError } from "@/wallet/connected";
import type { useTokens } from "@/state/use-tokens";
import { formatAmount, formatMoney } from "@/wallet/amount";
import { networkById, networks } from "@/wallet/networks";
import { arrangeTokens, type Token, tokenKey, valueOf } from "@/wallet/token";
import { Notice } from "./notice";
import { Tile } from "./tile";
import styles from "./token-panel.module.css";

type Props = {
  query: ReturnType<typeof useTokens>;
  sendable: readonly Token[];
  onSend(token: Token): void;
};

export function TokenPanel({ query, sendable, onSend }: Props) {
  const { data, error, isPending, refetch } = query;
  const { priced, unpriced, test, total } = arrangeTokens(data?.tokens ?? []);
  const row = (token: Token) => (
    <TokenRow key={tokenKey(token)} token={token} onSend={sendable.includes(token) ? onSend : undefined} />
  );
  const again = (
    <button type="button" className="button-outline" onClick={() => refetch()}>
      Try again
    </button>
  );

  return (
    <section aria-labelledby="tokens-title">
      <div className={styles.head}>
        <h2 id="tokens-title">Tokens</h2>
        {priced.length > 0 && <p className={styles.total}>{formatMoney(total)}</p>}
      </div>

      {isPending && <Loading />}
      {error && !data && <Problem problem={(error as TokensError).problem}>{again}</Problem>}
      {error && data && (
        <Notice level="note" title="These balances may be out of date">
          <p>The last update did not get through.</p>
          {again}
        </Notice>
      )}
      {data && data.unavailable.length > 0 && (
        <Notice level="note" title={`${data.unavailable.map((id) => networkById(id).name).join(", ")} did not answer`}>
          <p>Tokens there are missing from this list.</p>
          {again}
        </Notice>
      )}
      {data && data.tokens.length === 0 && (
        <p className={styles.empty}>
          This address has no tokens on {networks.map((network) => network.name).join(", ")}.
        </p>
      )}

      {priced.length > 0 && <ul className={styles.list}>{priced.map(row)}</ul>}
      {test.length > 0 && (
        <>
          <h3 className={styles.group}>Test networks</h3>
          <ul className={styles.list}>{test.map(row)}</ul>
        </>
      )}
      {unpriced.length > 0 && (
        <details className={styles.hidden}>
          <summary>{unpriced.length} without a price</summary>
          <p>Anyone can put a token in your wallet, under any name. Without a price it is most likely spam.</p>
          <ul className={styles.list}>
            {unpriced.map((token) => (
              <TokenRow key={tokenKey(token)} token={token} />
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

/** Words that make a row of columns into a sentence when it is read out loud. */
const Unseen = ({ children }: { children: string }) => <span className="visually-hidden">{children}</span>;

function TokenRow({ token, onSend }: { token: Token; onSend?: (token: Token) => void }) {
  const network = networkById(token.chainId).name;
  const amount = formatAmount(token.balance, token.decimals);
  const value = valueOf(token);
  const content = (
    <>
      <Tile address={token.address} />
      <span className={styles.names} translate="no">
        <span className={styles.symbol}>{token.symbol} </span>
        <span className={styles.soft}>
          {token.name} on {network}
        </span>
      </span>
      <Unseen>You have</Unseen>
      <span className={styles.numbers}>
        <span className={styles.amount}>{amount}</span>
        {value !== null && (
          <span className={styles.soft}>
            <Unseen>worth </Unseen>
            {formatMoney(value)}
          </span>
        )}
      </span>
    </>
  );

  if (!onSend) return <li className={styles.row}>{content}</li>;
  return (
    <li>
      <button type="button" className={styles.row} onClick={() => onSend(token)}>
        <Unseen>Send</Unseen>
        {content}
      </button>
    </li>
  );
}

function Loading() {
  return (
    <div role="status">
      <span className="visually-hidden">Loading your tokens</span>
      <ul className={styles.list} aria-hidden="true">
        {[0, 1, 2, 3].map((index) => (
          <li key={index} className={styles.row} data-loading>
            <span className={styles.blankTile} />
            <span className={styles.blankText} />
          </li>
        ))}
      </ul>
    </div>
  );
}

function Problem({ problem, children }: { problem: string; children: ReactNode }) {
  if (problem === "missing-key" || problem === "bad-key") {
    return (
      <Notice
        level="stop"
        title={problem === "missing-key" ? "This site has no Alchemy key yet" : "Alchemy did not accept the key"}
      >
        <p>
          Put your key in <code>.env.local</code> as <code>ALCHEMY_API_KEY</code>, then start the site again.
        </p>
      </Notice>
    );
  }
  if (problem === "refused") {
    return (
      <Notice level="stop" title="Alchemy refused to answer">
        <p>Open your app in the Alchemy dashboard and check that these networks are switched on:</p>
        <p>{networks.map((network) => network.name).join(", ")}.</p>
        {children}
      </Notice>
    );
  }
  return (
    <Notice level="stop" title={problem === "busy" ? "Alchemy is busy" : "Your tokens did not load"}>
      <p>{problem === "busy" ? "Wait a few seconds." : "Check your internet connection."} Your tokens are safe.</p>
      {children}
    </Notice>
  );
}
