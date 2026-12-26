"use client";

import { openWalletWindow, signOut } from "@/state/appkit";
import { useHouse } from "@/state/use-house";
import { useSignedInWallet, useWalletIcon } from "@/state/use-signed-in-wallet";
import { useWindowColour } from "@/state/use-window-colour";
import { type Accounts, kindOfAddress, shortAddress } from "@/wallet/address";
import { ChevronIcon } from "./icons";
import { lookFor } from "./tile";
import { TwoSides } from "./two-sides";
import styles from "./wallet-screen.module.css";

export function WalletScreen({ accounts }: { accounts: Accounts }) {
  const open = useSignedInWallet(accounts);
  return (
    <TwoSides open={open} base="/wallet">
      <AccountButton />
      <button type="button" className={`button-text ${styles.out}`} onClick={signOut}>
        Sign out
      </button>
    </TwoSides>
  );
}

/** The account in front, with the wallet that holds its keys. The two accounts can be in two different wallets. */
function AccountButton() {
  const { account, open } = useHouse();
  const kind = kindOfAddress(account);
  const icon = useWalletIcon(kind);
  const reconnect = open.reconnect[kind];
  useWindowColour(lookFor(account)["--ink"]);

  return (
    <button type="button" className={`button-outline ${styles.account}`} onClick={reconnect ?? (() => openWalletWindow(kind))}>
      {reconnect ? (
        "Reconnect wallet"
      ) : (
        <>
          {/* Wallets hand over their icon as a data URL. The next/image optimizer cannot read those. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {icon && <img src={icon} alt="" width="24" height="24" />}
          <span className="visually-hidden">Account </span>
          <code>{shortAddress(account)}</code>
          <ChevronIcon />
        </>
      )}
    </button>
  );
}
