import { useEffect, useMemo, useSyncExternalStore } from "react";
import { useConnection } from "wagmi";
import { type Accounts, accountsIn, sameAddress } from "@/wallet/address";
import { connectedWallet } from "@/wallet/connected";
import type { Kind } from "@/wallet/networks";
import { savedAddresses, sentTransfers } from "@/wallet/sent";
import { networkChoice, pickedNetwork } from "@/wallet/shown";
import {
  addAccount,
  appKit,
  connectedAddress,
  openWalletList,
  removeAccount,
  solanaSigner,
  subscribeAccounts,
  wagmiConfig,
  walletInfo,
} from "./appkit";
import type { OpenWallet } from "./open-wallet";

/** The app that holds the keys, such as "Trust Wallet". Also when it is on a phone. */
const useWalletName = (kind: Kind) => useSyncExternalStore(subscribeAccounts, () => walletInfo(kind)?.name, () => undefined);
export const useWalletIcon = (kind: Kind) => useSyncExternalStore(subscribeAccounts, () => walletInfo(kind)?.icon, () => undefined);

const subscribeState = (listener: () => void) => appKit?.subscribeState(listener) ?? (() => {});
/** False while AppKit is still looking for the wallet of the last visit. */
const useIsReady = () => useSyncExternalStore(subscribeState, () => Boolean(appKit?.getState().initialized), () => false);

/** wagmi knows best about its own account, because it is the one that signs with it. */
export function useConnectedAccounts(): Accounts {
  const { address: evm } = useConnection();
  const solana = useSyncExternalStore(subscribeAccounts, () => connectedAddress("solana") as Accounts["solana"] | null, () => null);
  return useMemo(() => ({ ...(evm && { evm }), ...(solana && { solana }) }), [evm, solana]);
}

/** The account that AppKit asks to sign in with. It has one of them in front, even if a wallet hands over two. */
export const useActiveAddress = () => useSyncExternalStore(subscribeAccounts, () => connectedAddress(), () => null);

/** The wallet of whoever is signed in. The accounts come from the session, not from the wallet. */
export function useSignedInWallet(accounts: Accounts): OpenWallet {
  const { evm, solana } = accounts;
  const connected = useConnectedAccounts();
  const isReady = useIsReady();
  const names = { evm: useWalletName("evm"), solana: useWalletName("solana") };
  const isAway = (kind: Kind) => {
    const [own, now] = [accounts[kind], connected[kind]];
    return isReady && own !== undefined && !(now && sameAddress(now, own));
  };
  const [evmIsAway, solanaIsAway] = [isAway("evm"), isAway("solana")];

  // The window was open to choose a wallet. AppKit leaves it open when that wallet was only locked.
  const areAllAway = accountsIn(accounts).length === Number(evmIsAway) + Number(solanaIsAway);
  useEffect(() => {
    if (areAllAway) return () => void appKit?.close();
  }, [areAllAway]);

  const evmName = names.evm ?? "Your wallet";
  const solanaName = names.solana ?? "Your Solana wallet";
  return useMemo(
    () => ({
      wallet: connectedWallet(
        { config: wagmiConfig, solana: solanaSigner },
        { ...(evm && { evm }), ...(solana && { solana }) },
        { evm: evmName, solana: solanaName },
      ),
      example: null,
      addresses: savedAddresses,
      sent: sentTransfers,
      networks: networkChoice,
      network: pickedNetwork,
      reconnect: {
        ...(evmIsAway && { evm: () => openWalletList("evm") }),
        ...(solanaIsAway && { solana: () => openWalletList("solana") }),
      },
      accounts: { add: addAccount, remove: removeAccount },
    }),
    [evm, evmIsAway, evmName, solana, solanaIsAway, solanaName],
  );
}
