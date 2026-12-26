import type { ReactNode } from "react";
import { NetworkPicker } from "./network-picker";
import styles from "./panel.module.css";

/** The top of every list that is about networks: what is in it, and which part of it to show. */
export function PanelHead({ children, filter }: { children?: ReactNode; filter?: ReactNode }) {
  return (
    <div className={styles.head}>
      {children}
      <div className={styles.filters}>
        <NetworkPicker />
        {filter}
      </div>
    </div>
  );
}
