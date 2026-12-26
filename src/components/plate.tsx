import type { Address } from "viem";
import { inGroups, shortAddress } from "@/wallet/address";
import { CopyButton } from "./copy-button";
import styles from "./plate.module.css";

/**
 * An enamel sign with a name and an address, like the number next to a front
 * door. `full` shows the whole address, unless the screen is too narrow for it.
 */
export function Plate({ name, address, full = false }: { name: string; address: Address; full?: boolean }) {
  return (
    <div className={styles.plate} data-full={full || undefined}>
      <p className={styles.name} translate="no">
        {name}
      </p>
      <span className={`${styles.address} ${styles.short}`} translate="no">
        {shortAddress(address)}
      </span>
      {full ? (
        <span className={styles.long}>
          <FullAddress address={address} />
        </span>
      ) : (
        <CopyButton text={address} label="Copy your address" />
      )}
    </div>
  );
}

/** The whole address on two lines, in groups that are easy to compare. */
export function FullAddress({ address }: { address: Address }) {
  const groups = inGroups(address);
  return (
    <span className={styles.full} translate="no">
      0x {groups.slice(0, 5).join(" ")} <span className={styles.secondLine}>{groups.slice(5).join(" ")}</span>
    </span>
  );
}

