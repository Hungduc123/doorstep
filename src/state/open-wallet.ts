import type { SavedAddress } from "@/wallet/address";
import { createExampleWallet, exampleAddresses, type ExampleWallet } from "@/wallet/example";
import type { SentTransfer } from "@/wallet/sent";
import type { Wallet } from "@/wallet/source";
import { createStore, type Store } from "@/wallet/store";

/** A wallet, together with what this browser remembers about it. */
export type OpenWallet = {
  wallet: Wallet;
  /** Set only for the example. */
  example: ExampleWallet | null;
  addresses: Store<SavedAddress[]>;
  sent: Store<SentTransfer[]>;
  /**
   * Set while the wallet itself is locked, or on another account. Reading still
   * works then, because the session knows whose tokens to show. Signing does not.
   */
  reconnect: (() => void) | null;
};

const wallet = createExampleWallet();

export const exampleWallet: OpenWallet = {
  wallet,
  example: wallet,
  addresses: createStore(exampleAddresses),
  sent: createStore<SentTransfer[]>([]),
  reconnect: null,
};
