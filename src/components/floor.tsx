import type { CSSProperties, ReactNode } from "react";
import styles from "./floor.module.css";

const ROWS = [0, 1, 2];

/**
 * A strip of floor in the current --tile-image. With `laying`, the tiles go
 * down one by one, starting at the threshold between the two floors.
 */
export function Floor({ side, laying = false, children }: { side: "mine" | "theirs"; laying?: boolean; children?: ReactNode }) {
  return (
    <div className={styles.floor} data-side={side}>
      {ROWS.map((row) => (
        <div
          key={row}
          className={styles.row}
          data-laying={laying || undefined}
          style={{ "--row": row } as CSSProperties}
          aria-hidden="true"
        />
      ))}
      <div className={styles.on}>{children}</div>
    </div>
  );
}
