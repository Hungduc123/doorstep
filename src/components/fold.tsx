import type { ReactNode } from "react";
import styles from "./fold.module.css";
import { ChevronIcon } from "./icons";

/** What we keep apart from the rest, and why. It stays closed until somebody asks for it. */
export function Fold({ title, why, children }: { title: string; why: string; children: ReactNode }) {
  return (
    <details className={styles.fold}>
      <summary>
        {title} <ChevronIcon />
      </summary>
      <p className={styles.why}>{why}</p>
      {children}
    </details>
  );
}
