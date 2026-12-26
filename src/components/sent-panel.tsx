import { type Address, isAddressEqual } from "viem";
import { useStore } from "@/state/use-store";
import type { Session } from "@/state/use-session";
import { findKnown, type KnownAddress, shortAddress } from "@/wallet/address";
import { exactAmount } from "@/wallet/amount";
import { networkById } from "@/wallet/networks";
import type { SentTransfer } from "@/wallet/sent";
import { OutsideIcon } from "./icons";
import styles from "./sent-panel.module.css";
import { Tile } from "./tile";

const STATUS: Record<SentTransfer["status"], string> = {
  pending: "On its way",
  confirmed: "Delivered",
  failed: "Failed",
  cancelled: "Cancelled",
  replaced: "Replaced",
};

const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export const nameOf = (address: Address, known: readonly KnownAddress[]) =>
  findKnown(address, known)?.name ?? shortAddress(address);

/** What was sent from this browser. The network has the full history. */
export function SentPanel({ session, known }: { session: Session; known: readonly KnownAddress[] }) {
  const list = useStore(session.sent).filter((sent) => isAddressEqual(sent.from, session.wallet.address));
  return (
    <section className={styles.panel} aria-labelledby="sent-title">
      <h2 id="sent-title">Sent</h2>
      {list.length === 0 ? (
        <p className={styles.empty}>Transfers from this browser show up here.</p>
      ) : (
        <ul className={styles.list}>
          {list.map((sent) => (
            <li key={sent.id} className={styles.row}>
              <Tile address={sent.to} />
              <span className={styles.what}>
                <strong>
                  {exactAmount(BigInt(sent.amount), sent.token.decimals)} {sent.token.symbol}
                </strong>{" "}
                to {nameOf(sent.to, known)}
                <span className={styles.when}>{day.format(sent.sentAt)}</span>
              </span>
              <span className={styles.status} data-status={sent.status}>
                {STATUS[sent.status]}
              </span>
              {!session.example && <ExplorerLink sent={sent} />}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function ExplorerLink({ sent, children }: { sent: SentTransfer; children?: string }) {
  const { name, url } = networkById(sent.token.chainId).blockExplorers.default;
  return (
    <a
      className={children ? undefined : "icon-button"}
      href={`${url}/tx/${sent.hash}`}
      target="_blank"
      rel="noreferrer"
      aria-label={children ? undefined : `Show on ${name}`}
    >
      {children ? `${children} ${name}` : <OutsideIcon />}
    </a>
  );
}
