import { useHouse } from "@/state/use-house";
import type { Kind } from "@/wallet/networks";
import styles from "./panel.module.css";

const WHY: Record<Kind, string> = {
  solana: "Solana works with accounts of its own. Connect one to see what is in it.",
  evm: "Your Solana account does not work on this network. Connect a wallet that has an address with 0x.",
};
export const CONNECT: Record<Kind, string> = { solana: "Connect a Solana account", evm: "Connect an Ethereum account" };

/** Stands where a list would be, if there is no network to read or no account for it. */
export function NothingInView() {
  const { open, shown, missingKinds, setSettingsAreOpen } = useHouse();
  const [kind] = missingKinds;
  if (shown.length === 0 || !kind) {
    return (
      <div className={styles.empty}>
        <p>Every network is switched off.</p>
        <button type="button" className={`button-outline ${styles.act}`} onClick={() => setSettingsAreOpen(true)}>
          Choose networks
        </button>
      </div>
    );
  }
  return (
    <div className={styles.empty}>
      <p>{WHY[kind]}</p>
      <button type="button" className={`button-outline ${styles.act}`} onClick={() => open.accounts?.add(kind)}>
        {CONNECT[kind]}
      </button>
    </div>
  );
}
