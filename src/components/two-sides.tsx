"use client";

import type { CSSProperties, MouseEvent, ReactNode } from "react";
import { Landings } from "@/state/landings";
import type { OpenWallet } from "@/state/open-wallet";
import { HouseProvider, useMakeHouse } from "@/state/use-house";
import { findKnown } from "@/wallet/address";
import { Floor } from "./floor";
import { Header } from "./header";
import { BackIcon } from "./icons";
import { Plate } from "./plate";
import { ROOM_IDS } from "./room-ids";
import { rooms } from "./rooms";
import { bareLook, lookFor } from "./tile";
import styles from "./two-sides.module.css";

type Props = {
  open: OpenWallet;
  base: string;
  /** The right end of the header. */
  children: ReactNode;
};

/**
 * Your side and theirs. On the left you pick something that is yours, and the
 * right side turns into what you can do with it. Each side takes its colours
 * from the tiles of its address.
 */
export function TwoSides({ open, base, children }: Props) {
  const house = useMakeHouse(open, base);
  const { wallet } = open;
  const { name, List, Action, whose } = rooms[house.room];
  const person = whose(house);
  const theirLook = person ? lookFor(person) : bareLook;
  const mark = { "--their-ink": theirLook["--ink"], "--their-wall": theirLook["--wall"] } as CSSProperties;

  const links = ROOM_IDS.map((id) => (
    <a
      key={id}
      href={house.pathOf(id)}
      aria-current={id === house.room ? "page" : undefined}
      onClick={(event: MouseEvent) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        house.goTo(id);
      }}
    >
      {rooms[id].name}
    </a>
  ));

  return (
    <HouseProvider value={house}>
      <div className={styles.screen} style={lookFor(wallet.address)} data-side={house.side}>
        <a className="skip-link" href="#theirs">
          Skip to the right side
        </a>
        <Header>{children}</Header>
        <Landings open={open} />

        <main className={styles.sides}>
          <div className={`${styles.side} ${styles.mine}`} style={mark}>
            <Floor side="mine">
              <Plate name={wallet.name} address={wallet.address} />
            </Floor>
            <div className={styles.content}>
              <nav className={styles.rooms} aria-label="Your wallet">
                {links}
              </nav>
              <List />
            </div>
          </div>

          <div id="theirs" className={`${styles.side} ${styles.theirs}`} style={theirLook}>
            <Floor side="theirs" key={person} laying={person !== null && (house.form.touched || house.room === "history")}>
              {person ? (
                <Plate name={findKnown(person, house.known)?.name ?? (house.room === "history" ? "No name" : "New address")} address={person} full />
              ) : (
                <p className={styles.nobody}>{house.room === "history" ? "Nobody yet" : "Who is it for?"}</p>
              )}
            </Floor>
            <div className={styles.content}>
              <button type="button" className={styles.back} onClick={() => house.setSide("mine")}>
                <BackIcon /> {name}
              </button>
              <Action />
            </div>
          </div>
        </main>

        <nav className={styles.bottom} aria-label="Your wallet">
          {links}
        </nav>
      </div>
    </HouseProvider>
  );
}
