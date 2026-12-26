import type { Address } from "viem";
import { shortAddress } from "@/wallet/address";
import styles from "./person-line.module.css";
import { Tile } from "./tile";

/** A person as the lists show them. */
export function PersonLine({ name, address }: { name: string; address: Address }) {
  return (
    <span className={styles.line} translate="no">
      <Tile address={address} />
      <span className={styles.name}>{name} </span>
      <span className={styles.address}>{shortAddress(address)}</span>
    </span>
  );
}
