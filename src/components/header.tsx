"use client";

import { useState } from "react";
import { useDisconnect } from "wagmi";
import type { Session } from "@/state/use-session";
import { ConnectDialog } from "./connect-dialog";
import styles from "./header.module.css";

export function Header({ session }: { session: Session }) {
  const [connecting, setConnecting] = useState(false);
  const disconnect = useDisconnect();

  return (
    <header className={styles.header}>
      <h1 className={styles.wordmark}>Doorstep</h1>
      <p className={styles.line}>Every address has its own tiles.</p>
      {session.example ? (
        <button type="button" className="button-outline" onClick={() => setConnecting(true)}>
          Connect wallet
        </button>
      ) : (
        <button type="button" className="button-outline" onClick={() => disconnect.mutate()}>
          Disconnect
        </button>
      )}
      {connecting && <ConnectDialog onClose={() => setConnecting(false)} />}
    </header>
  );
}
