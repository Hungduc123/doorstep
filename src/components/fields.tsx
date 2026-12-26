import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { formatUnits } from "viem";
import { useHouse } from "@/state/use-house";
import { kindOfAddress } from "@/wallet/address";
import type { Fields } from "@/state/use-transfer-form";
import { findPeople, MAX_NAME, peopleByUse, plain, readName } from "@/wallet/people";
import { type Token, tokenKey } from "@/wallet/token";
import { Dropdown } from "./dropdown";
import styles from "./fields.module.css";
import { BookIcon } from "./icons";
import { PersonLine } from "./person-line";

type Change = (next: Partial<Fields>) => void;

/** How much of a token, or how many of an NFT. */
export function AmountField({ token, attempted, onChange }: { token: Token; attempted: boolean; onChange: Change }) {
  const { open, form } = useHouse();
  const { fields, nft, amountProblem: problem } = form;
  const name = nft ? "count" : "amount";
  const [left, setLeft] = useState(false);
  const [filling, setFilling] = useState(false);
  const visible = problem !== null && (attempted || (left && fields[name] !== ""));

  const shownToken = useRef(token);
  useEffect(() => {
    shownToken.current = token;
  }, [token]);

  const fillAll = async () => {
    setFilling(true);
    try {
      const amount = formatUnits(await open.wallet.readSpendable(token), token.decimals);
      // The person can pick another token before the answer is there.
      if (tokenKey(shownToken.current) === tokenKey(token)) onChange({ [name]: amount });
    } catch {
      // The balance is on screen, so the person can still type it.
    } finally {
      setFilling(false);
    }
  };

  return (
    <div className={styles.field}>
      <label htmlFor="amount">{nft ? "How many" : "Amount"}</label>
      <div className={styles.box} data-wrong={visible || undefined}>
        <input
          id="amount"
          name="amount"
          className={styles.amount}
          inputMode={nft ? "numeric" : "decimal"}
          autoComplete="off"
          placeholder="0"
          value={fields[name]}
          aria-invalid={visible}
          aria-describedby={visible ? "amount-help" : undefined}
          onChange={(event) => onChange({ [name]: event.target.value })}
          onBlur={() => setLeft(true)}
        />
        <button type="button" className={styles.all} onClick={fillAll} disabled={filling}>
          {nft ? "All of them" : "Use all"}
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

const MAX_FOUND = 6;

/** Names are never this long. Until then it could still become one, unless it starts like an address of Ethereum. */
const isAddressText = (text: string) => /^\s*0/.test(text) || text.trim().length > MAX_NAME;
/** From here on it should be a whole address, so a mistake in it is worth showing. */
const WHOLE = { evm: 42, solana: 44 };
const EXAMPLE = { evm: "0x…", solana: "An address on Solana" };

/**
 * Takes an address, or the name of somebody who is saved. The address book has
 * all of them, but with hundreds it is faster to type two letters.
 */
export function RecipientField({ attempted, onChange }: { attempted: boolean; onChange: Change }) {
  const { saved: everybody, sentHere, form } = useHouse();
  const { fields, kind, recipient, recipientName, toProblem } = form;
  // Nobody can get anything with an address of the other kind.
  const saved = everybody.filter(({ address }) => kindOfAddress(address) === kind);
  const [left, setLeft] = useState(false);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  const isName = fields.to !== "" && !isAddressText(fields.to);
  const found = open && isName ? findPeople(saved, fields.to).slice(0, MAX_FOUND) : [];
  const isOpen = found.length > 0;
  const visible = toProblem !== null && !isOpen && (attempted || ((left || fields.to.trim().length >= WHOLE[kind]) && fields.to !== ""));

  const choose = (to: string) => {
    setOpen(false);
    onChange({ to, saveAs: "" });
    document.getElementById("amount")?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (isOpen && event.key === "ArrowDown") setActive((active + 1) % found.length);
    else if (isOpen && event.key === "ArrowUp") setActive((active + found.length - 1) % found.length);
    else if (isOpen && event.key === "Escape") setOpen(false);
    else if (event.key === "Enter") {
      if (isOpen) choose(found[Math.min(active, found.length - 1)].address);
      else event.currentTarget.form?.requestSubmit();
    } else return;
    event.preventDefault();
  };

  return (
    <div className={styles.field}>
      <label htmlFor="to">To</label>
      <div className={styles.search}>
        <div className={styles.box} data-wrong={visible || undefined}>
          {/* Two lines on a phone, so the whole address is always visible. */}
          <textarea
            id="to"
            name="to"
            className={styles.to}
            data-address={!isName || undefined}
            rows={1}
            placeholder={`${EXAMPLE[kind]}${saved.length > 0 ? " or a name" : ""}`}
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            translate="no"
            value={fields.to}
            aria-invalid={visible}
            aria-autocomplete="list"
            aria-haspopup="listbox"
            aria-controls="to-list"
            aria-activedescendant={isOpen ? `to-${active}` : undefined}
            aria-describedby={visible ? "to-help" : undefined}
            onChange={({ target }) => {
              // An address can come with spaces and line breaks in it. A name keeps its spaces.
              const text = target.value.replace(/\n/g, "");
              onChange({ to: isAddressText(text) ? text.replace(/\s+/g, "") : text });
              setOpen(true);
              setActive(0);
            }}
            onKeyDown={onKeyDown}
            onBlur={() => {
              setLeft(true);
              setOpen(false);
            }}
          />
          {saved.length > 0 && (
            <Dropdown
              label="Address book"
              icon={<BookIcon />}
              value={recipient}
              onChange={choose}
              choices={peopleByUse(saved, sentHere).map((person) => ({
                value: person.address,
                text: plain(person.name),
                content: <PersonLine {...person} />,
              }))}
            />
          )}
        </div>
        {isOpen && (
          <ul id="to-list" role="listbox" aria-label="Saved people" className={styles.found} onMouseDown={(event) => event.preventDefault()}>
            {found.map((person, index) => (
              <li
                key={person.address}
                id={`to-${index}`}
                role="option"
                aria-selected={index === active}
                onPointerMove={() => setActive(index)}
                onClick={() => choose(person.address)}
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
          {fields.saveAs.trim() && "problem" in readName(fields.saveAs, everybody, recipient) && (
            <p className={styles.help}>Somebody else has this name already, so it will not be saved.</p>
          )}
        </div>
      )}
    </div>
  );
}
