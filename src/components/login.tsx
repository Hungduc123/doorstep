"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import logo from "@/icons/logo.svg";
import type { SiteProblem } from "@/server/site";
import { openSignIn, openWalletWindow, signOut } from "@/state/appkit";
import { useActiveAddress } from "@/state/use-signed-in-wallet";
import { useWindowColour } from "@/state/use-window-colour";
import styles from "./login.module.css";
import { Notice } from "./notice";
import { FullAddress } from "./plate";
import { bareLook, lookFor } from "./tile";
import { Working } from "./working";

const LOBBY_INK = "#183c2c";

type Props = { problem: SiteProblem | null; site: string | null };

/**
 * The way in. The floor is a patchwork of other people's tiles, until a wallet is
 * connected. Then the whole floor is laid again in the tiles of that address.
 */
export function Login({ problem, site }: Props) {
  const address = useActiveAddress();
  const [opening, setOpening] = useState(false);
  const look = address ? lookFor(address) : { ...bareLook, "--ink": LOBBY_INK };
  useWindowColour(look["--ink"]);

  // AppKit first asks for its list of wallets, which can take a moment.
  const open = async (what: () => Promise<unknown> | undefined) => {
    setOpening(true);
    await what()?.catch(() => {});
    setOpening(false);
  };

  return (
    <main className={styles.page} style={look}>
      <div className={styles.patchwork} aria-hidden="true" />
      {address && <div key={address} className={styles.yours} aria-hidden="true" />}

      <div className={styles.sign}>
        {!problem && <Image src={logo} alt="" className={styles.logo} priority />}
        <h1>Doorstep</h1>
        {problem ? (
          <SiteNotice problem={problem} site={site} />
        ) : address ? (
          <>
            <p className={styles.text}>These are the tiles of your address. Sign in to go inside.</p>
            <p className={styles.address}>
              <FullAddress address={address} />
            </p>
            <button type="button" className={styles.enter} onClick={() => open(openSignIn)} aria-disabled={opening}>
              {opening ? <Working /> : null} Sign in
            </button>
            <button type="button" className={styles.other} onClick={signOut}>
              Use another wallet
            </button>
          </>
        ) : (
          <>
            <p className={styles.text}>
              A wallet that looks before it sends. Every address has its own floor tiles. Connect yours to see them.
            </p>
            <button type="button" className={styles.enter} onClick={() => open(openWalletWindow)} aria-disabled={opening}>
              {opening ? <Working /> : null} Connect wallet
            </button>
            <Link href="/example" className={styles.other}>
              Look around in an example wallet
            </Link>
          </>
        )}
      </div>
    </main>
  );
}

function SiteNotice({ problem, site }: { problem: SiteProblem; site: string | null }) {
  switch (problem) {
    case "no-secret":
      return (
        <Notice level="stop" title="Nobody can sign in here yet">
          <p>
            Set <code>SESSION_SECRET</code> to at least 32 random characters, then start the site again.
          </p>
        </Notice>
      );
    case "no-address":
      return (
        <Notice level="stop" title="Nobody can sign in here yet">
          <p>
            Set <code>APP_URL</code> to the address of this site, such as https://doorstep.example, then start it again.
          </p>
        </Notice>
      );
    case "other-address":
      return (
        <Notice level="stop" title="This is not the main address of this site">
          <p>
            Sign in at <a href={site!}>{site}</a>.
          </p>
        </Notice>
      );
  }
}
