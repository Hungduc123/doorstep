import Image from "next/image";
import { networkIcons } from "@/icons";
import { type Accounts, type Address, inGroups, shortAddress, startOf } from "@/wallet/address";
import { CopyButton } from "./copy-button";
import styles from "./plate.module.css";

/**
 * An enamel sign with a name and an address, like the number next to a front
 * door. It shows the whole address, unless the screen is too narrow for it.
 */
export function Plate({ name, address }: { name: string; address: Address }) {
  return (
    <div className={styles.plate}>
      <p className={styles.name} translate="no">
        {name}
      </p>
      <span className={`${styles.address} ${styles.short}`} translate="no">
        {shortAddress(address)}
      </span>
      <span className={styles.long}>
        <FullAddress address={address} />
      </span>
    </div>
  );
}

/** Your own sign. Every account has a line, behind the icon of its network. */
export function OwnPlate({ accounts: { evm, solana } }: { accounts: Accounts }) {
  const lines = [
    ...(evm ? [{ id: 1, address: evm, network: "Ethereum" } as const] : []),
    ...(solana ? [{ id: "solana", address: solana, network: "Solana" } as const] : []),
  ];
  return (
    <ul className={`${styles.plate} ${styles.own}`} aria-label={lines.length > 1 ? "Your addresses" : "Your address"}>
      {lines.map(({ id, address, network }) => (
        <li key={id}>
          <Image src={networkIcons[id]} alt="" />
          <span translate="no">{shortAddress(address)}</span>
          <CopyButton text={address} label={lines.length > 1 ? `Copy your address on ${network}` : "Copy your address"} />
        </li>
      ))}
    </ul>
  );
}

/** The whole address on two lines, in groups that are easy to compare. */
export function FullAddress({ address }: { address: Address }) {
  const groups = inGroups(address);
  const half = Math.ceil(groups.length / 2);
  return (
    <span className={styles.full} data-start={startOf(address) || undefined} translate="no">
      {startOf(address)} {groups.slice(0, half).join(" ")} <span className={styles.secondLine}>{groups.slice(half).join(" ")}</span>
    </span>
  );
}
