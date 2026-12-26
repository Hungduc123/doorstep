import Image from "next/image";
import { useState } from "react";
import { networkIcons } from "@/icons";
import { useHouse } from "@/state/use-house";
import { useHydrated } from "@/state/use-hydrated";
import { problemOf } from "@/state/use-reading";
import { findKnown } from "@/wallet/address";
import { formatAmount } from "@/wallet/amount";
import { directionOf, otherSide, type Transfer } from "@/wallet/history";
import { networkById, networks } from "@/wallet/networks";
import { Dropdown } from "./dropdown";
import styles from "./history-panel.module.css";
import { ChevronIcon } from "./icons";
import { Notice } from "./notice";
import { ReadProblem } from "./read-problem";
import { LoadingRows, Row, Rows } from "./row";
import { Tile } from "./tile";
import line from "./token-line.module.css";
import { TokenMark } from "./token-mark";
import { Who } from "./who";
import { STATUS } from "./words";

const ALL = "all";
const time = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" });
const day = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long" });
const oldDay = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric" });

function dayName(at: number, now: Date): string {
  const date = new Date(at);
  const daysAgo = Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 86_400_000);
  if (daysAgo <= 0) return "Today";
  if (daysAgo === 1) return "Yesterday";
  return daysAgo < 7 || date.getFullYear() === now.getFullYear() ? day.format(date) : oldDay.format(date);
}

/** Everything that came in and went out, on every network, with the newest first. */
export function HistoryPanel() {
  const { history, bait: allBait, historyQuery } = useHouse();
  const { data, error, isPending, isFetchingNextPage, hasNextPage, fetchNextPage, refetch } = historyQuery;
  const [network, setNetwork] = useState(ALL);
  const hydrated = useHydrated();

  if (!hydrated || (isPending && history.length === 0)) return <LoadingRows>Loading your history</LoadingRows>;

  const isShown = ({ token }: Transfer) => network === ALL || String(token.chainId) === network;
  const shown = history.filter(isShown);
  const bait = allBait.filter(isShown);
  const days = Map.groupBy(shown, ({ at }) => dayName(at, new Date()));
  const missing = [...new Set(data?.pages.flatMap((page) => page.unavailable) ?? [])].map((id) => networkById(id).name);

  return (
    <section aria-label="History">
      <div className={styles.head}>
        <Dropdown
          label="Network"
          value={network}
          onChange={setNetwork}
          choices={[
            { value: ALL, text: "All networks", content: "All networks" },
            ...networks.map(({ id, name, testnet }) => ({
              value: String(id),
              text: name,
              content: (
                <span className={styles.network}>
                  <Image src={networkIcons[id]} alt="" data-test={testnet || undefined} />
                  {name}
                </span>
              ),
            })),
          ]}
        />
      </div>

      {error && <ReadProblem what="Your history" problem={problemOf(error) ?? "unreachable"} onRetry={() => refetch()} />}
      {missing.length > 0 && (
        <Notice level="note" title={`${missing.join(", ")} did not answer`}>
          <p>Transfers there are missing from this list.</p>
          <button type="button" className="button-outline" onClick={() => refetch()}>
            Try again
          </button>
        </Notice>
      )}
      {!error && shown.length === 0 && (
        <p className={styles.empty}>
          {network === ALL ? "Nothing has come in or gone out yet." : `Nothing on ${networks.find(({ id }) => String(id) === network)!.name} yet.`}
        </p>
      )}

      {[...days].map(([name, list]) => (
        <div key={name} className={styles.day}>
          <h2>{name}</h2>
          <Rows>
            {list.map((transfer) => (
              <TransferRow key={transfer.id} transfer={transfer} />
            ))}
          </Rows>
        </div>
      ))}

      {hasNextPage && (
        <button
          type="button"
          className={`button-outline ${styles.more}`}
          aria-disabled={isFetchingNextPage}
          onClick={() => !isFetchingNextPage && fetchNextPage()}
        >
          {isFetchingNextPage ? "Loading older transfers" : "Show older transfers"}
        </button>
      )}

      {bait.length > 0 && (
        <details className={styles.bait}>
          <summary>
            {bait.length} from an address that imitates somebody <ChevronIcon />
          </summary>
          <p>Scammers send a tiny amount, so that you copy their address from here instead of the real one.</p>
          <Rows>
            {bait.map((transfer) => (
              <TransferRow key={transfer.id} transfer={transfer} />
            ))}
          </Rows>
        </details>
      )}
    </section>
  );
}

function TransferRow({ transfer }: { transfer: Transfer }) {
  const { open, known, transfer: picked, pickTransfer } = useHouse();
  const { token, amount, status, at } = transfer;
  const owner = open.wallet.address;
  const direction = directionOf(transfer, owner);
  const person = otherSide(transfer, owner);
  const sign = status !== "confirmed" || direction === "to-yourself" ? "" : direction === "sent" ? "−" : "+";

  return (
    <Row isPicked={picked?.id === transfer.id} onPick={() => pickTransfer(transfer)}>
      <span className={line.line}>
        <TokenMark token={token} />
        <span className={line.names}>
          <span className={styles.who}>
            {direction === "to-yourself" ? (
              "Sent to yourself"
            ) : (
              <>
                {direction === "sent" ? "To" : "From"} <Tile address={person} size="tiny" />{" "}
                <Who address={person} name={findKnown(person, known)?.name} />
              </>
            )}
          </span>
          <span className={line.soft}>
            {token.symbol} on {networkById(token.chainId).name}
          </span>
        </span>
        <span className={line.numbers}>
          <span className={line.amount} data-direction={direction}>
            {sign}
            {formatAmount(amount, token.decimals)}
          </span>
          <span className={line.soft} data-status={status}>
            {status === "confirmed" ? time.format(at) : STATUS[status]}
          </span>
        </span>
      </span>
    </Row>
  );
}
