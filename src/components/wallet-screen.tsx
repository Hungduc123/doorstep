"use client";

import type { Address } from "viem";
import { openWalletWindow, signOut } from "@/state/appkit";
import { useSignedInWallet, useWalletIcon } from "@/state/use-signed-in-wallet";
import { useWindowColour } from "@/state/use-window-colour";
import { shortAddress } from "@/wallet/address";
import { ChevronIcon } from "./icons";
import { lookFor } from "./tile";
import { TwoSides } from "./two-sides";
import styles from "./wallet-screen.module.css";

export function WalletScreen({ address }: { address: Address }) {
  const open = useSignedInWallet(address);
  const icon = useWalletIcon();
  useWindowColour(lookFor(address)["--ink"]);

  return (
    <TwoSides open={open} base="/wallet">
      <button type="button" className={`button-outline ${styles.account}`} onClick={open.reconnect ?? openWalletWindow}>
        {open.reconnect ? (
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
