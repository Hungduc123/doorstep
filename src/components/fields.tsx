import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { formatUnits } from "viem";
import { useHouse } from "@/state/use-house";
import type { Fields } from "@/state/use-transfer-form";
import { findPeople, MAX_NAME, readName, recentPeople } from "@/wallet/people";
import { type Token, tokenKey } from "@/wallet/token";
import styles from "./fields.module.css";
import { PersonLine } from "./person-line";
import { Tile } from "./tile";

type Change = (next: Partial<Fields>) => void;

export function AmountField({ token, attempted, onChange }: { token: Token; attempted: boolean; onChange: Change }) {
  const { open, form } = useHouse();
  const { fields, amountProblem: problem } = form;
  const [left, setLeft] = useState(false);
  const [filling, setFilling] = useState(false);
  const visible = problem !== null && (attempted || (left && fields.amount !== ""));

  const shownToken = useRef(token);
  useEffect(() => {
    shownToken.current = token;
  }, [token]);

  const fillAll = async () => {
    setFilling(true);
    try {
      const amount = formatUnits(await open.wallet.readSpendable(token), token.decimals);
      // The person can pick another token before the answer is there.
      if (tokenKey(shownToken.current) === tokenKey(token)) onChange({ amount });
    } catch {
      // The balance is on screen, so the person can still type it.
    } finally {
      setFilling(false);
    }
  };

  return (
    <div className={styles.field}>
      <label htmlFor="amount">Amount</label>
      <div className={styles.box} data-wrong={visible || undefined}>
        <input
          id="amount"
          name="amount"
          className={styles.amount}
          inputMode="decimal"
          autoComplete="off"
          placeholder="0"
          value={fields.amount}
          aria-invalid={visible}
          aria-describedby={visible ? "amount-help" : undefined}
          onChange={(event) => onChange({ amount: event.target.value })}
          onBlur={() => setLeft(true)}
        />
        <button type="button" className={styles.all} onClick={fillAll} disabled={filling}>
          Use all
        </button>
      </div>
      {visible && (
        <p id="amount-help" className={styles.help} role="alert">
          {problem}
        </p>
      )}
    </div>
  );
}

const RECENT = 4;
const MAX_FOUND = 6;

/**
 * Takes an address, or the name of somebody who is saved. Only the last few
 * people are always in view. With hundreds of them, typing two letters is faster
 * than looking, and the whole list is in the room called People.
 */
export function RecipientField({ attempted, onChange }: { attempted: boolean; onChange: Change }) {
  const { saved, sentHere, form, goTo } = useHouse();
  const { fields, recipient, recipientName, toProblem } = form;
  const [left, setLeft] = useState(false);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  const isName = fields.to !== "" && !/^0/.test(fields.to);
  const found = open && isName ? findPeople(saved, fields.to).slice(0, MAX_FOUND) : [];
  const isOpen = found.length > 0;
  const visible = toProblem !== null && !isOpen && (attempted || ((left || fields.to.trim().length >= 42) && fields.to !== ""));
  const recent = recentPeople(saved, sentHere, RECENT);

  const choose = (index: number) => {
    setOpen(false);
    onChange({ to: found[index].address, saveAs: "" });
    document.getElementById("amount")?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (isOpen && event.key === "ArrowDown") setActive((active + 1) % found.length);
    else if (isOpen && event.key === "ArrowUp") setActive((active + found.length - 1) % found.length);
    else if (isOpen && event.key === "Escape") setOpen(false);
    else if (event.key === "Enter") {
      if (isOpen) choose(Math.min(active, found.length - 1));
      else event.currentTarget.form?.requestSubmit();
    } else return;
    event.preventDefault();
  };

  return (
    <div className={styles.field}>
      <label htmlFor="to">To</label>
      <div className={styles.search}>
        {/* Two lines on a phone, so the whole address is always visible. */}
        <textarea
          id="to"
          name="to"
          className={`${styles.box} ${styles.to}`}
          data-address={!isName || undefined}
          rows={1}
          placeholder={saved.length > 0 ? "0x… or a name" : "0x…"}
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          translate="no"
          value={fields.to}
          data-wrong={visible || undefined}
          aria-invalid={visible}
          aria-autocomplete="list"
          aria-haspopup="listbox"
          aria-controls="to-list"
          aria-activedescendant={isOpen ? `to-${active}` : undefined}
          aria-describedby={visible ? "to-help" : undefined}
          onChange={({ target }) => {
            // An address can come with spaces and line breaks in it. A name keeps its spaces.
            const text = target.value.replace(/\n/g, "");
            onChange({ to: /^\s*0/.test(text) ? text.replace(/\s+/g, "") : text });
            setOpen(true);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
          onBlur={() => {
            setLeft(true);
            setOpen(false);
          }}
        />
        {isOpen && (
          <ul id="to-list" role="listbox" aria-label="Saved people" className={styles.found} onMouseDown={(event) => event.preventDefault()}>
            {found.map((person, index) => (
              <li
                key={person.address}
                id={`to-${index}`}
                role="option"
                aria-selected={index === active}
                onPointerMove={() => setActive(index)}
                onClick={() => choose(index)}
              >
                <PersonLine {...person} />
              </li>
            ))}
          </ul>
        )}
      </div>
      {visible && (
        <p id="to-help" className={styles.help} role="alert">
          {toProblem}
        </p>
      )}

      {recent.length > 0 && (
        <div className={styles.recent}>
          <ul aria-label="Recent people">
            {recent.map(({ name, address }) => (
              <li key={address}>
                <button type="button" aria-pressed={address === recipient} onClick={() => onChange({ to: address, saveAs: "" })}>
                  <Tile address={address} size="small" />
                  <span translate="no">{name}</span>
                </button>
              </li>
            ))}
          </ul>
          {saved.length > recent.length && (
            <button type="button" className="button-text" onClick={() => goTo("people")}>
              All {saved.length}
            </button>
          )}
        </div>
      )}

      {recipient && !recipientName && (
        <div className={styles.saveAs}>
          <label htmlFor="save-as">Save it as</label>
          <input
            id="save-as"
            autoComplete="off"
            maxLength={MAX_NAME}
            placeholder="A name, if you like"
            value={fields.saveAs}
            onChange={(event) => onChange({ saveAs: event.target.value })}
          />
          {fields.saveAs.trim() && "problem" in readName(fields.saveAs, saved, null) && (
            <p className={styles.help}>Somebody else has this name already, so it will not be saved.</p>
          )}
        </div>
      )}
    </div>
  );
}
