import type { AppKitNetwork } from "@reown/appkit/networks";
import { createAppKit } from "@reown/appkit/react";
import { WagmiAdapter } from "@reown/appkit-adapter-wagmi";
import { OptionsController } from "@reown/appkit-controllers";
import { networkIcons } from "@/icons";
import { networks } from "@/wallet/networks";
import { signIn } from "./sign-in";

/** Reown lets everybody use this one on localhost. Any other site needs its own. */
const LOCALHOST_PROJECT_ID = "b56e18d47c72ab683b10814fe9495694";
const projectId = process.env.NEXT_PUBLIC_REOWN_PROJECT_ID || LOCALHOST_PROJECT_ID;

const PHANTOM = "a797aa35c0fadbfc1a53e7f675162ed5226968b44a19ee3d24385c64d1d3c393";
const TRUST_WALLET = "4622a2b2d6af1c9844944291e5e7351a6aa24cd7b23099efac1b2fd875da31a0";
const METAMASK = "c57ca95b47569778a828d19178114f4db188b89b763c899ba0be274e97267d96";

const appKitNetworks = [...networks] as [AppKitNetwork, ...AppKitNetwork[]];

const adapter = new WagmiAdapter({ projectId, networks: appKitNetworks, ssr: true });

export const wagmiConfig = adapter.wagmiConfig;

export const themeVariables = {
  "--apkt-font-family": "var(--text)",
  "--apkt-accent": "#1d4a40",
  "--apkt-border-radius-master": "1px",
  "--apkt-z-index": 10,
} as const;

// Base Account and the Coinbase SDK each bring a large library, which also reports to Coinbase. Their
// extensions announce themselves like any other wallet. AppKit 2.0.0 ignores `enableBaseAccount` in its options.
OptionsController.setEnableBaseAccount(false);

/** The window belongs to the page, so there is none while the server renders. */
export const appKit =
  typeof window === "undefined"
    ? null
    : createAppKit({
        adapters: [adapter],
        projectId,
        networks: appKitNetworks,
        defaultNetwork: appKitNetworks[0],
        chainImages: Object.fromEntries(networks.map(({ id }) => [id, networkIcons[id].src])),
        metadata: {
          name: "Doorstep",
          description: "A wallet that checks before you sign",
          url: window.location.origin,
          icons: [`${window.location.origin}/icon.svg`],
        },
        siwx: signIn,
        themeMode: "light",
        themeVariables,
        featuredWalletIds: [PHANTOM, TRUST_WALLET, METAMASK],
        // Doorstep reads every network by itself, whichever one the wallet is on.
        allowUnsupportedChain: true,
        enableCoinbase: false,
        // Sending has to go through the checks of this app. The rest is not part of it.
        features: {
          send: false,
          receive: false,
          swaps: false,
          onramp: false,
          history: false,
          email: false,
          socials: false,
          analytics: false,
        },
        debug: process.env.NODE_ENV === "development",
      });

/** Shows the wallets to choose from, or the account if there already is one. */
export const openWalletWindow = () => appKit?.open();

/** Shows the wallets to choose from, also when AppKit still remembers one that is locked. */
export const openWalletList = () => appKit?.open({ view: "Connect" });

/** Asks for the signature again. AppKit does this by itself after connecting. The view is missing from its types. */
export const openSignIn = () => appKit?.open({ view: "SIWXSignMessage" } as never);

/** Disconnects the wallet, which also ends the session. */
export async function signOut() {
  await appKit?.disconnect().catch(() => {});
  await signIn.setSessions([]);
}
