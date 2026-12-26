import { useEffect, useRef } from "react";
import { useHouse } from "@/state/use-house";
import { shortAddress } from "@/wallet/address";
import { families, type Kind, mainNetworksOpen, type Network } from "@/wallet/networks";
import { showNetworks, TEST_NETWORKS } from "@/wallet/shown";
import { CopyButton } from "./copy-button";
import { CrossIcon } from "./icons";
import { NetworkLine } from "./network-line";
import { CONNECT } from "./nothing-in-view";
import styles from "./settings.module.css";
import { Switch } from "./switch";
import { Tile } from "./tile";

/** Opens on top of everything. The browser keeps the focus inside, and Escape closes it. */
export function Settings() {
  const { settingsAreOpen, setSettingsAreOpen } = useHouse();
  const dialog = useRef<HTMLDialogElement>(null);
  const close = () => setSettingsAreOpen(false);

  useEffect(() => {
    if (settingsAreOpen) dialog.current?.showModal();
    else dialog.current?.close();
  }, [settingsAreOpen]);

  return (
    <dialog
      ref={dialog}
      className={styles.dialog}
      aria-labelledby="settings-title"
      onClose={close}
      onClick={(event) => event.target === dialog.current && close()}
    >
      {settingsAreOpen && (
        <div className={styles.inside}>
          <div className={styles.head}>
            <h2 id="settings-title">Settings</h2>
            <button type="button" className="icon-button" aria-label="Close" onClick={close}>
              <CrossIcon />
            </button>
          </div>
          <Networks />
          <Accounts />
        </div>
      )}
    </dialog>
  );
}

function Networks() {
  const { open, shown } = useHouse();
  const show = (ids: Parameters<typeof showNetworks>[0], isOn: boolean) => open.networks.set(showNetworks(ids, isOn));
  const row = ({ id, name }: Network) => (
    <li key={id}>
      <Switch wide checked={shown.includes(id)} onChange={(isOn) => show([id], isOn)}>
        <NetworkLine id={id} name={name} />
      </Switch>
    </li>
  );
  return (
    <section aria-labelledby="networks-title">
      <h3 id="networks-title">Networks</h3>
      <p className={styles.why}>
        Doorstep only reads the ones that are on.
        {!mainNetworksOpen && !open.example && " This copy of it only sends on test networks."}
      </p>
      <div className={styles.columns}>
        <div>
          <h4>Main networks</h4>
          <ul>{families.map(({ main }) => row(main))}</ul>
        </div>
        <div>
          <h4>Test networks</h4>
          <div>
            <Switch wide checked={TEST_NETWORKS.every((id) => shown.includes(id))} onChange={(isOn) => show(TEST_NETWORKS, isOn)}>
              All
            </Switch>
          </div>
          <ul>{families.map(({ test }) => row(test))}</ul>
        </div>
      </div>
    </section>
  );
}

const KINDS: { kind: Kind; name: string }[] = [
  { kind: "evm", name: "Ethereum and networks like it" },
  { kind: "solana", name: "Solana" },
];

function Accounts() {
  const { open, mine, setSettingsAreOpen } = useHouse();
  const { accounts } = open.wallet;
  /** The page starts over with other accounts, so the settings make room for it. */
  const change = (how: "add" | "remove", kind: Kind) => {
    setSettingsAreOpen(false);
    open.accounts?.[how](kind);
  };
  return (
    <section aria-labelledby="accounts-title">
      <h3 id="accounts-title">Accounts</h3>
      <ul>
        {KINDS.map(({ kind, name }) => {
          const address = accounts[kind];
          return (
            <li key={kind} className={styles.account}>
              {address && <Tile address={address} />}
              <span className={styles.whose}>
                {name}
                {address && <code translate="no">{shortAddress(address)}</code>}
              </span>
              {address && <CopyButton text={address} label={`Copy your address on ${kind === "evm" ? "Ethereum" : "Solana"}`} />}
              {open.accounts && address && mine.length > 1 && (
                <button type="button" className="button-text" onClick={() => change("remove", kind)}>
                  Remove
                  <span className="visually-hidden"> the account on {name}</span>
                </button>
              )}
              {open.accounts && !address && (
                <button type="button" className="button-outline" onClick={() => change("add", kind)}>
                  {CONNECT[kind]}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
