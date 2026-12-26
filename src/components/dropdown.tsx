"use client";

import { type KeyboardEvent, type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import styles from "./dropdown.module.css";
import { ChevronIcon } from "./icons";

export type Choice = {
  value: string;
  /** Typing the first letters of this jumps to the choice. */
  text: string;
  content: ReactNode;
};

type Props = {
  label: string;
  value: string | null;
  choices: readonly Choice[];
  /** What the closed dropdown shows, if that is not one of the choices. */
  empty?: ReactNode;
  /** Makes the button an icon that never changes. The list then fills whatever the dropdown is placed in. */
  icon?: ReactNode;
  className?: string;
  onChange(value: string): void;
};

const TYPING_PAUSE = 600;

/**
 * A dropdown that can show more than plain text. It works like the one that the
 * browser has: the focus stays on the button, the arrow keys, Home, End and
 * typing move through the list, Enter chooses and Escape closes.
 * https://www.w3.org/WAI/ARIA/apg/patterns/combobox/examples/combobox-select-only/
 */
export function Dropdown({ label, value, choices, empty, icon, className, onChange }: Props) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const typed = useRef({ text: "", at: 0 });
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const selected = choices.findIndex((choice) => choice.value === value);
  const showsValue = selected >= 0 && !icon;

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [open]);

  // The list ends above the end of the screen, so that its last choice is in reach.
  useLayoutEffect(() => {
    if (!open || !list.current) return;
    const { top } = list.current.getBoundingClientRect();
    list.current.style.setProperty("--room", `${Math.round(window.innerHeight - top - 12)}px`);
  }, [open]);

  useEffect(() => {
    if (open) list.current?.children[active]?.scrollIntoView({ block: "nearest" });
  }, [active, open]);

  const show = () => {
    setActive(Math.max(selected, 0));
    setOpen(true);
  };
  const choose = (index: number) => {
    setOpen(false);
    if (index !== selected) onChange(choices[index].value);
  };

  const find = (key: string, now: number) => {
    const { text, at } = typed.current;
    const search = (now - at < TYPING_PAUSE ? text : "") + key.toLowerCase();
    typed.current = { text: search, at: now };
    // The same letter again goes to the next one that starts with it.
    const repeats = Array.from(search).every((letter) => letter === search[0]);
    const from = repeats ? active + 1 : active;
    const start = repeats ? search[0] : search;
    const order = choices.map((_, offset) => (from + offset) % choices.length);
    const match = order.find((index) => choices[index].text.toLowerCase().startsWith(start));
    if (match !== undefined) setActive(match);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const { key } = event;
    const last = choices.length - 1;
    const isLetter = key.length === 1 && key !== " " && !event.ctrlKey && !event.metaKey && !event.altKey;
    if (!open) {
      if (key !== "ArrowDown" && key !== "ArrowUp" && !isLetter) return;
      show();
      if (isLetter) find(key, event.timeStamp);
    } else if (key === "ArrowDown") setActive(Math.min(active + 1, last));
    else if (key === "ArrowUp") setActive(Math.max(active - 1, 0));
    else if (key === "Home") setActive(0);
    else if (key === "End") setActive(last);
    else if (key === "Enter" || key === " ") choose(active);
    else if (key === "Escape") setOpen(false);
    else if (isLetter) find(key, event.timeStamp);
    else return;
    event.preventDefault();
  };

  return (
    <div ref={root} className={`${styles.dropdown} ${className ?? ""}`} data-icon={icon ? true : undefined}>
      <button
        type="button"
        role="combobox"
        className={icon ? "icon-button" : styles.button}
        aria-label={showsValue ? undefined : label}
        aria-labelledby={showsValue ? `${id}-label ${id}-value` : undefined}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-activedescendant={open ? `${id}-${active}` : undefined}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={onKeyDown}
        onBlur={() => setOpen(false)}
      >
        {icon ?? (
          <>
            <span id={`${id}-label`} hidden>
              {label}
            </span>
            <span id={`${id}-value`} className={styles.value}>
              {choices[selected]?.content ?? empty}
            </span>
            <ChevronIcon />
          </>
        )}
      </button>
      {open && (
        <ul
          ref={list}
          id={`${id}-list`}
          role="listbox"
          aria-label={label}
          className={styles.list}
          // The button keeps the focus, also while somebody drags the scrollbar.
          onMouseDown={(event) => event.preventDefault()}
        >
          {choices.map((choice, index) => (
            <li
              key={choice.value}
              id={`${id}-${index}`}
              role="option"
              className={styles.choice}
              aria-selected={index === selected}
              data-active={index === active || undefined}
              onPointerMove={() => setActive(index)}
              onClick={() => choose(index)}
            >
              {choice.content}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
