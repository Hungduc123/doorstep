import Link from "next/link";
import type { ReactNode } from "react";
import { DoorIcon, SettingsIcon } from "./icons";
import styles from "./header.module.css";

type Props = {
  /** The rooms. A phone has them at the bottom instead. */
  rooms: ReactNode;
  /** What somebody can do about the wallet as a whole. */
  children: ReactNode;
  onSettings(): void;
};

export function Header({ rooms, children, onSettings }: Props) {
  return (
    <header className={styles.header}>
      <h1 className={styles.wordmark}>
        <Link href="/">
          <DoorIcon /> <span>Doorstep</span>
        </Link>
      </h1>
      <nav className={styles.rooms} aria-label="Your wallet">
        {rooms}
      </nav>
      {children}
      <button type="button" className={`icon-button ${styles.settings}`} aria-label="Settings" onClick={onSettings}>
        <SettingsIcon />
      </button>
    </header>
  );
}
