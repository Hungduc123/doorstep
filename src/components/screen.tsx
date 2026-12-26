"use client";

import { useMemo, useState } from "react";
import { Landings } from "@/state/landings";
import { type Session, useSession } from "@/state/use-session";
import { useStore } from "@/state/use-store";
import { useTokens } from "@/state/use-tokens";
import { useTransferForm } from "@/state/use-transfer-form";
import type { KnownAddress } from "@/wallet/address";
import { type Token, tokenKey } from "@/wallet/token";
import { Floor } from "./floor";
import { Header } from "./header";
import { Plate } from "./plate";
import styles from "./screen.module.css";
import { SendPanel } from "./send-panel";
import { SentPanel } from "./sent-panel";
import { bareLook, lookFor } from "./tile";
import { TokenPanel } from "./token-panel";
import { YOU } from "./words";

const NO_TOKENS: Token[] = [];

export function Screen() {
  const session = useSession();
  // A new key throws away the form. A transfer that was filled in for one
  // account can never be sent from another.
  return <TwoSides key={`${session.wallet.kind} ${session.wallet.address}`} session={session} />;
}

/** Your side and theirs. Each side takes its colours from the tiles of its address. */
function TwoSides({ session }: { session: Session }) {
  const { wallet, addresses, sent } = session;
  const [view, setView] = useState<"tokens" | "send">("tokens");
  const saved = useStore(addresses);
  const history = useStore(sent);

  const known = useMemo<KnownAddress[]>(
    () => [
      { name: YOU, address: wallet.address },
      ...saved,
      ...history.filter((entry) => entry.status === "confirmed").map((entry) => ({ name: null, address: entry.to })),
    ],
    [history, saved, wallet.address],
  );

  const query = useTokens(wallet);
  const tokens = query.data?.tokens ?? NO_TOKENS;
  const form = useTransferForm(session, tokens, known);
  const { recipient, recipientName } = form;

  const choose = (token: Token) => {
    form.change({ token: tokenKey(token), amount: "" });
    setView("send");
    // Wait until the phone layout has switched to the other side.
    requestAnimationFrame(() => document.getElementById("amount")?.focus());
  };

  return (
    <div className={styles.screen} style={lookFor(wallet.address)} data-view={view}>
      <a className="skip-link" href="#send">
        Skip to sending
      </a>
      <Header session={session} />
      <Landings session={session} />

      <main className={styles.sides}>
        <div className={`${styles.side} ${styles.mine}`}>
          <Floor side="mine">
            <Plate name={wallet.name} address={wallet.address} />
          </Floor>
          <div className={styles.content}>
            <TokenPanel query={query} sendable={form.sendable} onSend={choose} />
            <SentPanel session={session} known={known} />
          </div>
        </div>

        <div
          id="send"
          className={`${styles.side} ${styles.theirs}`}
          style={recipient ? lookFor(recipient) : bareLook}
        >
          <Floor side="theirs" key={recipient} laying={form.touched && recipient !== null}>
            {recipient ? (
              <Plate name={recipientName ?? "New address"} address={recipient} full />
            ) : (
              <p className={styles.nobody}>Who is it for?</p>
            )}
          </Floor>
          <div className={styles.content}>
            <SendPanel session={session} form={form} known={known} query={query} />
          </div>
        </div>
      </main>

      <nav className={styles.views} aria-label="Views">
        <button type="button" aria-current={view === "tokens" || undefined} onClick={() => setView("tokens")}>
          Tokens
        </button>
        <button type="button" aria-current={view === "send" || undefined} onClick={() => setView("send")}>
          Send
        </button>
      </nav>
    </div>
  );
}
