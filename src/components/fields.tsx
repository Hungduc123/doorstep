import { useEffect, useRef, useState } from "react";
import { type Address, formatUnits } from "viem";
import { useStore } from "@/state/use-store";
import type { Session } from "@/state/use-session";
import type { Fields, TransferForm } from "@/state/use-transfer-form";
import { formatAmount } from "@/wallet/amount";
import { networkById } from "@/wallet/networks";
import type { Wallet } from "@/wallet/source";
import { type Token, tokenKey } from "@/wallet/token";
import styles from "./fields.module.css";
import { ChevronIcon } from "./icons";
import { Tile } from "./tile";

type AmountProps = {
  wallet: Wallet;
  token: Token;
  sendable: readonly Token[];
  value: string;
  problem: string | null;
  attempted: boolean;
  onChange(next: Partial<Fields>): void;
};

export function AmountField({ wallet, token, sendable, value, problem, attempted, onChange }: AmountProps) {
  const [left, setLeft] = useState(false);
  const [filling, setFilling] = useState(false);
  const visible = problem !== null && (attempted || (left && value !== ""));

  const shownToken = useRef(token);
  useEffect(() => {
    shownToken.current = token;
  }, [token]);

  const fillAll = async () => {
    setFilling(true);
    try {
      const amount = formatUnits(await wallet.readSpendable(token), token.decimals);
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
          value={value}
          aria-invalid={visible}
          aria-describedby="amount-help"
          onChange={(event) => onChange({ amount: event.target.value })}
          onBlur={() => setLeft(true)}
        />
        <div className={`select ${styles.token}`}>
          <Tile address={token.address} size="small" />
          <select
            aria-label="Token"
            value={tokenKey(token)}
            onChange={(event) => onChange({ token: event.target.value, amount: "" })}
          >
            {sendable.map((option) => (
              <option key={tokenKey(option)} value={tokenKey(option)}>
                {option.symbol} on {networkById(option.chainId).name}
              </option>
            ))}
          </select>
          <ChevronIcon />
        </div>
      </div>
      <div className={styles.help}>
        <p id="amount-help" role={visible ? "alert" : undefined} data-wrong={visible || undefined}>
          {visible ? problem : `You have ${formatAmount(token.balance, token.decimals)} ${token.symbol}`}
        </p>
        <button type="button" className="button-text" onClick={fillAll} disabled={filling}>
          Use all
        </button>
      </div>
    </div>
  );
}

type AddressProps = {
  session: Session;
  form: TransferForm;
  attempted: boolean;
  onForget(address: Address): void;
};

export function AddressField({ session, form, attempted, onForget }: AddressProps) {
  const [left, setLeft] = useState(false);
  const saved = useStore(session.addresses);
  const { fields, recipient, recipientName, toProblem, change } = form;
  const visible = toProblem !== null && (attempted || ((left || fields.to.trim().length >= 42) && fields.to !== ""));
  const isSaved = saved.some((entry) => entry.address === recipient);

  return (
    <div className={styles.field}>
      <label htmlFor="to">To</label>
      {/* Two lines on a phone, so the whole address is always visible. */}
      <textarea
        id="to"
        name="to"
        className={`${styles.box} ${styles.address}`}
        rows={1}
        placeholder="0x…"
        autoComplete="off"
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        translate="no"
        value={fields.to}
        data-wrong={visible || undefined}
        aria-invalid={visible}
        aria-describedby={visible ? "to-help" : undefined}
        onChange={(event) => change({ to: event.target.value.replace(/\s+/g, "") })}
        onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          event.preventDefault();
          event.currentTarget.form?.requestSubmit();
        }}
        onBlur={() => setLeft(true)}
      />
      {visible && (
        <p id="to-help" className={styles.help} role="alert" data-wrong>
          {toProblem}
        </p>
      )}

      {saved.length > 0 && (
        <ul className={styles.saved} aria-label="Saved addresses">
          {saved.map(({ name, address }) => (
            <li key={address}>
              <button type="button" aria-pressed={address === recipient} onClick={() => change({ to: address, saveAs: "" })}>
                <Tile address={address} />
                <span translate="no">{name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {recipient && isSaved && !session.example && (
        <button type="button" className="button-text" onClick={() => onForget(recipient)}>
          Forget {recipientName}
        </button>
      )}
      {recipient && !recipientName && (
        <div className={styles.saveAs}>
          <label htmlFor="save-as">Save it as</label>
          <input
            id="save-as"
            autoComplete="off"
            maxLength={24}
            placeholder="A name, if you like"
            value={fields.saveAs}
            onChange={(event) => change({ saveAs: event.target.value })}
          />
        </div>
      )}
    </div>
  );
}
