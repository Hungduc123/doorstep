import { useHouse } from "@/state/use-house";
import { findKnown, isNobody } from "@/wallet/address";
import { directionOf, otherSide, type Transfer } from "@/wallet/history";
import styles from "./party.module.css";
import { Tile } from "./tile";
import { Who } from "./who";

/** Who was on the other end of a transfer, and which way it went. */
export function Party({ transfer }: { transfer: Transfer }) {
  const { open, known } = useHouse();
  const owner = open.wallet.address;
  const direction = directionOf(transfer, owner);
  const person = otherSide(transfer, owner);

  if (direction === "to-yourself") return <span className={styles.party}>Sent to yourself</span>;
  // NFTs are made by sending them from an address that nobody has.
  if (transfer.nft && isNobody(person)) {
    return <span className={styles.party}>{direction === "sent" ? "Burned" : "Minted"}</span>;
  }
  return (
    <span className={styles.party}>
      {direction === "sent" ? "To" : "From"} <Tile address={person} size="tiny" />{" "}
      <Who address={person} name={findKnown(person, known)?.name} />
    </span>
  );
}
