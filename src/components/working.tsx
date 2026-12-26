import styles from "./working.module.css";

/** Four small tiles that are laid again and again. */
export function Working() {
  return (
    <span className={styles.working} aria-hidden="true">
      <i />
      <i />
      <i />
      <i />
    </span>
  );
}
