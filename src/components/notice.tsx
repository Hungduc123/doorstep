import type { ReactNode } from "react";
import type { Level } from "@/wallet/check";
import { CareIcon, NoteIcon, StopIcon } from "./icons";
import styles from "./notice.module.css";

const ICONS = { stop: StopIcon, confirm: CareIcon, note: NoteIcon };

export function Notice({ level, title, children }: { level: Level; title: string; children?: ReactNode }) {
  const Icon = ICONS[level];
  return (
    <div className={styles.notice} data-level={level}>
      <p className={styles.title}>
        <Icon />
        {title}
      </p>
      {children && <div className={styles.body}>{children}</div>}
    </div>
  );
}
