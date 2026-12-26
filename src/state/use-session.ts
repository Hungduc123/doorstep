import { useMemo } from "react";
import { useConfig, useConnection } from "wagmi";
import type { SavedAddress } from "@/wallet/address";
import { connectedWallet } from "@/wallet/connected";
import { createExampleWallet, exampleAddresses, type ExampleWallet } from "@/wallet/example";
import { savedAddresses, type SentTransfer, sentTransfers } from "@/wallet/sent";
import type { Wallet } from "@/wallet/source";
import { createStore, type Store } from "@/wallet/store";

/** A wallet, together with what this browser remembers about it. */
export type Session = {
  wallet: Wallet;
  /** Set only while the example is on screen. */
  example: ExampleWallet | null;
  addresses: Store<SavedAddress[]>;
  sent: Store<SentTransfer[]>;
};

const exampleWallet = createExampleWallet();
const exampleSession: Session = {
  wallet: exampleWallet,
  example: exampleWallet,
  addresses: createStore(exampleAddresses),
  sent: createStore<SentTransfer[]>([]),
};

/** The connected wallet, or the example while nothing is connected. */
export function useSession(): Session {
  const config = useConfig();
  const { address, connector, status } = useConnection();
  const name = connector?.name ?? "Your wallet";
  const isOpen = status === "connected" || status === "reconnecting";

  return useMemo(() => {
    if (!isOpen || !address) return exampleSession;
    return {
      wallet: connectedWallet(config, address, name),
      example: null,
      addresses: savedAddresses,
      sent: sentTransfers,
    };
  }, [address, config, isOpen, name]);
}
