"use client";

import { useEffect, useRef } from "react";
import { UserRejectedRequestError } from "viem";
import { type Connector, useConnect, useConnectors } from "wagmi";
import { networks } from "@/wallet/networks";
import styles from "./connect-dialog.module.css";
import { CrossIcon, OutsideIcon } from "./icons";
import { Notice } from "./notice";

/** Rendered only while it is open, so it can look at `window` directly. */
export function ConnectDialog({ onClose }: { onClose(): void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const connect = useConnect();
  const wallets = useWallets();

  useEffect(() => dialog.current?.showModal(), []);

  const choose = (connector: Connector) =>
    connect.mutate(
      // If the wallet is on a network this app does not know, reading still works.
      { connector },
      { onSuccess: () => dialog.current?.close() },
    );

  return (
    <dialog ref={dialog} className={styles.dialog} aria-labelledby="connect-title" closedby="any" onClose={onClose}>
      <div className={styles.head}>
        <h2 id="connect-title">Connect wallet</h2>
        <button type="button" className="icon-button" aria-label="Close" onClick={() => dialog.current?.close()}>
          <CrossIcon />
        </button>
      </div>

      {wallets.length > 0 ? (
        <>
          <p>Doorstep can then see your address and tokens. It cannot move anything without you.</p>
          <ul className={styles.wallets}>
            {wallets.map((connector) => {
              const waiting = connect.isPending && connect.variables.connector === connector;
              return (
                <li key={connector.uid}>
                  <button type="button" onClick={() => choose(connector)} disabled={connect.isPending}>
                    {/* The icon comes from the wallet as a data URL. The next/image optimizer cannot read those. */}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {connector.icon ? <img src={connector.icon.trim()} alt="" width="32" height="32" /> : null}
                    <span>{connector.id === "injected" ? "Browser wallet" : connector.name}</span>
                    {waiting && <span className={styles.waiting}>Open your wallet…</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      ) : (
        <>
          <p>
            There is no wallet in this browser. Install one, reload this page, and it will show up here. You can keep
            using the example until then.
          </p>
          <ul className={styles.links}>
            <li>
              <a href="https://metamask.io/download" target="_blank" rel="noreferrer">
                MetaMask <OutsideIcon />
              </a>
            </li>
            <li>
              <a href="https://trustwallet.com/browser-extension" target="_blank" rel="noreferrer">
                Trust Wallet <OutsideIcon />
              </a>
            </li>
          </ul>
        </>
      )}

      <div aria-live="polite">
        {connect.error && (
          <Notice
            level="stop"
            title={connect.error instanceof UserRejectedRequestError ? "You declined the connection" : "The wallet did not connect"}
          >
            Choose a wallet to try again.
          </Notice>
        )}
      </div>
      <p className={styles.networks}>Reads {networks.map((network) => network.name).join(", ")}.</p>
    </dialog>
  );
}

/** Wallets announce themselves. An older one that does not is offered under a general name. */
function useWallets(): Connector[] {
  const connectors = useConnectors();
  const announced = connectors.filter((connector) => connector.id !== "injected");
  if (announced.length > 0) return announced;
  return "ethereum" in window ? [...connectors] : [];
}
