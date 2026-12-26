import { useState } from "react";
import { useHouse } from "@/state/use-house";
import { useHydrated } from "@/state/use-hydrated";
import { problemOf } from "@/state/use-reading";
import { formatAmount } from "@/wallet/amount";
import { directionOf, type Transfer } from "@/wallet/history";
import { networkById, networks } from "@/wallet/networks";
import { Dropdown } from "./dropdown";
import { Fold } from "./fold";
import styles from "./history-panel.module.css";
import { NetworkLine } from "./network-line";
import { Notice } from "./notice";
import panel from "./panel.module.css";
import { Party } from "./party";
import { PickOne } from "./pick-one";
import { ReadProblem } from "./read-problem";
import { LoadingRows, Row, Rows } from "./row";
import line from "./token-line.module.css";
import { TransferMark } from "./token-mark";
import { STATUS } from "./words";

const ALL = "all";
const KINDS = [
  { value: "all", text: "All" },
  { value: "tokens", text: "Tokens" },
  { value: "nfts", text: "NFTs" },
] as const;
type Kind = (typeof KINDS)[number]["value"];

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
  const { history, bait: allBait, spam: allSpam, historyQuery } = useHouse();
  const { data, error, isPending, isFetchingNextPage, hasNextPage, fetchNextPage, refetch } = historyQuery;
  const [network, setNetwork] = useState(ALL);
  const [kind, setKind] = useState<Kind>("all");
  const hydrated = useHydrated();

  if (!hydrated || (isPending && history.length === 0)) return <LoadingRows>Loading your history</LoadingRows>;

  const isShown = ({ token, nft }: Transfer) =>
    (network === ALL || String(token.chainId) === network) && (kind === "all" || (kind === "nfts") === Boolean(nft));
  const [shown, bait, spam] = [history, allBait, allSpam].map((list) => list.filter(isShown));
  const days = Map.groupBy(shown, ({ at }) => dayName(at, new Date()));
  const missing = [...new Set(data?.pages.flatMap((page) => page.unavailable) ?? [])].map((id) => networkById(id).name);

  return (
    <section aria-label="History">
      <div className={panel.head}>
        <PickOne<Kind> label="What to show" value={kind} choices={KINDS} onChange={setKind} />
        <Dropdown
          label="Network"
          className={panel.filter}
          value={network}
          onChange={setNetwork}
          choices={[
            { value: ALL, text: "All networks", content: "All networks" },
            ...networks.map(({ id, name }) => ({ value: String(id), text: name, content: <NetworkLine id={id} name={name} /> })),
          ]}
        />
      </div>

      {error && <ReadProblem what="Your history" problem={problemOf(error) ?? "unreachable"} onRetry={() => refetch()} />}
      {missing.length > 0 && (
        <>
          <Notice level="note" title={`${missing.join(", ")} did not answer`}>
            <p>Transfers there are missing from this list.</p>
          </Notice>
          <button type="button" className={`button-outline ${panel.again}`} onClick={() => refetch()}>
            Try again
          </button>
        </>
      )}
      {!error && shown.length === 0 && (
        <p className={panel.empty}>
          {network === ALL && kind === "all"
            ? "Nothing has come in or gone out yet."
            : `No ${{ all: "transfers", tokens: "tokens", nfts: "NFTs" }[kind]}${network === ALL ? "" : ` on ${networks.find(({ id }) => String(id) === network)!.name}`} ${hasNextPage ? "in this part of your history" : "yet"}.`}
        </p>
      )}

      {[...days].map(([name, list]) => (
        <div key={name} className={styles.day}>
          <h2>{name}</h2>
          <TransferRows transfers={list} />
        </div>
      ))}

      {hasNextPage && (
        <button
          type="button"
          className={`button-outline ${panel.more}`}
          aria-disabled={isFetchingNextPage}
          onClick={() => !isFetchingNextPage && fetchNextPage()}
        >
          {isFetchingNextPage ? "Loading older transfers" : "Show older transfers"}
        </button>
      )}

      {bait.length > 0 && (
        <Fold
          title={`${bait.length} from an address that imitates somebody`}
          why="Scammers send a tiny amount, so that you copy their address from here instead of the real one."
        >
          <TransferRows transfers={bait} />
        </Fold>
      )}
      {spam.length > 0 && (
        <Fold
          title={`${spam.length} ${spam.length === 1 ? "NFT" : "NFTs"} that nobody asked for`}
          why="Alchemy lists the makers of these as spam. Do not open links that they show."
        >
          <TransferRows transfers={spam} />
        </Fold>
      )}
    </section>
  );
}

const TransferRows = ({ transfers }: { transfers: readonly Transfer[] }) => (
  <Rows>
    {transfers.map((transfer) => (
      <TransferRow key={transfer.id} transfer={transfer} />
    ))}
  </Rows>
);

function TransferRow({ transfer }: { transfer: Transfer }) {
  const { open, transfer: picked, pickTransfer } = useHouse();
  const { token, nft, amount, status, at } = transfer;
  const direction = directionOf(transfer, open.wallet.address);
  const sign = status !== "confirmed" || direction === "to-yourself" ? "" : direction === "sent" ? "−" : "+";

  return (
    <Row isPicked={picked?.id === transfer.id} onPick={() => pickTransfer(transfer)}>
      <span className={line.line}>
        <TransferMark transfer={transfer} />
        <span className={line.names}>
          <Party transfer={transfer} />{" "}
          <span className={line.soft}>
            {nft?.name ?? token.symbol} on {networkById(token.chainId).name}
          </span>
        </span>
        <span className={line.numbers}>
          <span className={line.amount}>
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
