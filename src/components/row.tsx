import type { ReactNode } from "react";
import styles from "./row.module.css";

type Props = {
  /** The right side shows what belongs to this row. */
  isPicked: boolean;
  onPick(): void;
  children: ReactNode;
  /** Buttons of their own next to it. */
  extra?: ReactNode;
};

/**
 * One thing on the left that can be picked. The picked row reaches over to the
 * other side and takes its colour, so you can see that the two belong together.
 */
export function Row({ isPicked, onPick, children, extra }: Props) {
  return (
    <li className={styles.row} data-picked={isPicked || undefined}>
      <button type="button" className={styles.pick} aria-current={isPicked || undefined} onClick={onPick}>
        {children}
      </button>
      {extra}
    </li>
  );
}

export function Rows({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <ul className={styles.rows} aria-label={label}>
      {children}
    </ul>
  );
}

/** Rows without words, while the real ones are loading. */
export function LoadingRows({ children }: { children: string }) {
  return (
    <div role="status">
      <span className="visually-hidden">{children}</span>
      <ul className={styles.rows} aria-hidden="true">
        {[0, 1, 2, 3].map((index) => (
          <li key={index} className={styles.blank}>
            <span />
            <span />
          </li>
        ))}
      </ul>
    </div>
  );
}
