"use client";

import type { CSSProperties, MouseEvent, ReactNode } from "react";
import { Landings } from "@/state/landings";
import type { OpenWallet } from "@/state/open-wallet";
import { HouseProvider, useMakeHouse } from "@/state/use-house";
import { Floor } from "./floor";
import { Header } from "./header";
import { BackIcon } from "./icons";
import { OwnPlate, Plate } from "./plate";
import { ROOM_IDS } from "./room-ids";
import { rooms } from "./rooms";
import { Settings } from "./settings";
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
  const { name, List, Action, whose, nobody, laysFloor } = rooms[house.room];
  const owner = whose(house);
  const theirLook = owner ? lookFor(owner.address) : bareLook;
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
        <Header rooms={links} onSettings={() => house.setSettingsAreOpen(true)}>
          {children}
        </Header>
        <Landings open={open} />
        <Settings />

        <main className={styles.sides}>
          <div className={`${styles.side} ${styles.mine}`} style={mark}>
            <Floor side="mine">
              <OwnPlate accounts={wallet.accounts} />
            </Floor>
            <div className={styles.content}>
              <List />
            </div>
          </div>

          <div id="theirs" className={`${styles.side} ${styles.theirs}`} style={theirLook}>
            <div className={styles.pinned}>
              <Floor side="theirs" key={owner?.address} laying={owner !== null && (laysFloor || house.form.touched)}>
                {owner ? <Plate {...owner} /> : <p className={styles.nobody}>{nobody(house)}</p>}
              </Floor>
              <div id="action" className={styles.content}>
                <button type="button" id="back" className={styles.back} onClick={() => house.setSide("mine")}>
                  <BackIcon /> {name}
                </button>
                <Action />
              </div>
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
