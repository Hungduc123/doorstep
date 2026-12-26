import type { SavedAddress } from "@/wallet/address";
import { createExampleWallet, exampleAddresses, type ExampleWallet } from "@/wallet/example";
import type { Kind, NetworkId } from "@/wallet/networks";
import type { SentTransfer } from "@/wallet/sent";
import type { NetworkChoice } from "@/wallet/shown";
import type { Wallet } from "@/wallet/source";
import { createStore, type Store } from "@/wallet/store";

/** A wallet, together with what this browser remembers about it. */
export type OpenWallet = {
  wallet: Wallet;
  /** Set only for the example. */
  example: ExampleWallet | null;
  addresses: Store<SavedAddress[]>;
  sent: Store<SentTransfer[]>;
  /** Which networks are shown at all. */
  networks: Store<NetworkChoice>;
  /** The one that somebody looks at, or null for all of them. */
  network: Store<NetworkId | null>;
  /**
   * Set for an account while its wallet is locked, or on another account. Reading
   * still works then, because the session knows whose tokens to show. Signing does not.
   */
  reconnect: Partial<Record<Kind, () => void>>;
  /** Null for the example, which has both. */
  accounts: { add(kind: Kind): void; remove(kind: Kind): void } | null;
};

const wallet = createExampleWallet();

export const exampleWallet: OpenWallet = {
  wallet,
  example: wallet,
  addresses: createStore(exampleAddresses),
  sent: createStore<SentTransfer[]>([]),
  networks: createStore<NetworkChoice>({}),
  network: createStore<NetworkId | null>(null),
  reconnect: {},
  accounts: null,
};
