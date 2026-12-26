import type { ReactNode } from "react";
import styles from "./switch.module.css";

type Props = {
  checked: boolean;
  onChange(checked: boolean): void;
  /** Fills a whole row, with the switch at its end. */
  wide?: boolean;
  children: ReactNode;
};

export function Switch({ checked, onChange, wide, children }: Props) {
  return (
    <label className={styles.switch} data-wide={wide || undefined}>
      <input type="checkbox" role="switch" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      {children}
    </label>
  );
}
