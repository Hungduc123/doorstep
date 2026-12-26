"use client";

import { openWalletWindow, signOut } from "@/state/appkit";
import { useSignedInWallet, useWalletIcon } from "@/state/use-signed-in-wallet";
import { useWindowColour } from "@/state/use-window-colour";
import { type Accounts, accountsIn, kindOfAddress, shortAddress } from "@/wallet/address";
import { ChevronIcon } from "./icons";
import { lookFor } from "./tile";
import { TwoSides } from "./two-sides";
import styles from "./wallet-screen.module.css";

export function WalletScreen({ accounts }: { accounts: Accounts }) {
  const open = useSignedInWallet(accounts);
  const [address] = accountsIn(accounts);
  const kind = kindOfAddress(address);
  const icon = useWalletIcon(kind);
  const reconnect = open.reconnect[kind];
  useWindowColour(lookFor(address)["--ink"]);

  return (
    <TwoSides open={open} base="/wallet">
      <button type="button" className={`button-outline ${styles.account}`} onClick={reconnect ?? openWalletWindow}>
        {reconnect ? (
          "Reconnect wallet"
        ) : (
          <>
            {/* Wallets hand over their icon as a data URL. The next/image optimizer cannot read those. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {icon && <img src={icon} alt="" width="24" height="24" />}
            <span className="visually-hidden">Account </span>
            <code>{shortAddress(address)}</code>
            <ChevronIcon />
          </>
        )}
      </button>
      <button type="button" className={`button-text ${styles.out}`} onClick={signOut}>
        Sign out
      </button>
    </TwoSides>
  );
}
