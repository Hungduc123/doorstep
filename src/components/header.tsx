import Link from "next/link";
import type { ReactNode } from "react";
import styles from "./header.module.css";

/** `children`: what somebody can do about the wallet as a whole. */
export function Header({ children }: { children: ReactNode }) {
  return (
    <header className={styles.header}>
      <h1 className={styles.wordmark}>
        <Link href="/">Doorstep</Link>
      </h1>
      <p className={styles.line}>Every address has its own tiles.</p>
      {children}
    </header>
  );
}
