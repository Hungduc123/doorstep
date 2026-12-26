import Image from "next/image";
import { networkIcons } from "@/icons";
import { isTestNetwork, type NetworkId } from "@/wallet/networks";
import { TilesIcon } from "./icons";
import styles from "./network-line.module.css";

/** Something on a network, behind the icon of that network. Without an `id` it is about all of them. */
export function NetworkLine({ id, name, count }: { id: NetworkId | null; name: string; count?: number }) {
  return (
    <span className={styles.line}>
      {id === null ? (
        <TilesIcon />
      ) : (
        <Image className={styles.icon} src={networkIcons[id]} alt="" data-test={isTestNetwork(id) || undefined} />
      )}
      <span className={styles.name}>{name}</span>
      {count !== undefined && <span className={styles.count}>{count}</span>}
    </span>
  );
}
