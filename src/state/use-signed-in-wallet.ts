import { useEffect, useMemo, useSyncExternalStore } from "react";
import { type Address, isAddressEqual } from "viem";
import { useConnection } from "wagmi";
import { connectedWallet } from "@/wallet/connected";
import { savedAddresses, sentTransfers } from "@/wallet/sent";
import { appKit, openWalletList, wagmiConfig } from "./appkit";
import type { OpenWallet } from "./open-wallet";

const subscribe = (listener: () => void) => appKit?.subscribeWalletInfo(listener) ?? (() => {});

/** The app that holds the keys, such as "Trust Wallet". Also when it is on a phone. */
export const useWalletName = () => useSyncExternalStore(subscribe, () => appKit?.getWalletInfo()?.name, () => undefined);
export const useWalletIcon = () => useSyncExternalStore(subscribe, () => appKit?.getWalletInfo()?.icon, () => undefined);

const subscribeState = (listener: () => void) => appKit?.subscribeState(listener) ?? (() => {});
/** False while AppKit is still looking for the wallet of the last visit. */
const useIsReady = () => useSyncExternalStore(subscribeState, () => Boolean(appKit?.getState().initialized), () => false);

/** The wallet of whoever is signed in. The address comes from the session, not from the wallet. */
export function useSignedInWallet(address: Address): OpenWallet {
  const connection = useConnection();
  const isReady = useIsReady();
  const name = useWalletName() ?? "Your wallet";
  const isAway = isReady && !(connection.address && isAddressEqual(connection.address, address));

  // The window was open to choose a wallet. AppKit leaves it open when that wallet was only locked.
  useEffect(() => {
    if (isAway) return () => void appKit?.close();
  }, [isAway]);

  return useMemo(
    () => ({
      wallet: connectedWallet(wagmiConfig, address, name),
      example: null,
      addresses: savedAddresses,
      sent: sentTransfers,
      reconnect: isAway ? openWalletList : null,
    }),
    [address, isAway, name],
  );
}
