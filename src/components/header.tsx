import Link from "next/link";
import type { ReactNode } from "react";
import styles from "./header.module.css";

type Props = {
  /** The rooms. A phone has them at the bottom instead. */
  rooms: ReactNode;
  /** What somebody can do about the wallet as a whole. */
  children: ReactNode;
};

export function Header({ rooms, children }: Props) {
  return (
    <header className={styles.header}>
      <h1 className={styles.wordmark}>
        <Link href="/">Doorstep</Link>
      </h1>
      <nav className={styles.rooms} aria-label="Your wallet">
        {rooms}
      </nav>
      {children}
    </header>
  );
}
