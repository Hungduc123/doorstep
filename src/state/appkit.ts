import { type AppKitNetwork, solana, solanaDevnet } from "@reown/appkit/networks";
import { type AppKit, createAppKit } from "@reown/appkit/react";
import { SolanaAdapter } from "@reown/appkit-adapter-solana";
import { WagmiAdapter } from "@reown/appkit-adapter-wagmi";
import { OptionsController } from "@reown/appkit-controllers";
import { networkIcons } from "@/icons";
import { type Address, toAddress } from "@/wallet/address";
import { evmNetworks, isTestNetwork, type Kind, networkById, type SolanaId } from "@/wallet/networks";
import { NotAccepted } from "@/wallet/send";
import type { SolanaSigner } from "@/wallet/solana/engine";
import { close, isSignedIn, signInWith } from "./sign-in";

/** Reown lets everybody use this one on localhost. Any other site needs its own. */
const LOCALHOST_PROJECT_ID = "b56e18d47c72ab683b10814fe9495694";
const projectId = process.env.NEXT_PUBLIC_REOWN_PROJECT_ID || LOCALHOST_PROJECT_ID;

const PHANTOM = "a797aa35c0fadbfc1a53e7f675162ed5226968b44a19ee3d24385c64d1d3c393";
const TRUST_WALLET = "4622a2b2d6af1c9844944291e5e7351a6aa24cd7b23099efac1b2fd875da31a0";
const METAMASK = "c57ca95b47569778a828d19178114f4db188b89b763c899ba0be274e97267d96";

/** AppKit has names of its own for the two kinds, and for the networks of Solana. */
const NAMESPACE = { evm: "eip155", solana: "solana" } as const satisfies Record<Kind, string>;
// These are fine as they are, but the types that AppKit has for networks do not agree with those of viem.
const SOLANA = { solana, "solana-devnet": solanaDevnet } as unknown as Record<SolanaId, AppKitNetwork>;
const forEvm = [...evmNetworks] as unknown as [AppKitNetwork, ...AppKitNetwork[]];
const adapter = new WagmiAdapter({ projectId, networks: forEvm, ssr: true });

export const wagmiConfig = adapter.wagmiConfig;

export const themeVariables = {
  "--apkt-font-family": "var(--text)",
  "--apkt-accent": "#183c2c",
  "--apkt-border-radius-master": "1px",
  "--apkt-z-index": 10,
} as const;

// Base Account and the Coinbase SDK each bring a large library, which also reports to Coinbase. Their
// extensions announce themselves like any other wallet. AppKit 2.0.0 ignores `enableBaseAccount` in its options.
OptionsController.setEnableBaseAccount(false);

/** The window belongs to the page, so there is none while the server renders. */
export const appKit: AppKit | null =
  typeof window === "undefined"
    ? null
    : createAppKit({
        adapters: [adapter, new SolanaAdapter()],
        projectId,
        networks: [...forEvm, ...Object.values(SOLANA)],
        defaultNetwork: forEvm[0],
        chainImages: {
          ...Object.fromEntries(evmNetworks.map(({ id }) => [id, networkIcons[id].src])),
          [solana.id]: networkIcons.solana.src,
          [solanaDevnet.id]: networkIcons["solana-devnet"].src,
        },
        metadata: {
          name: "Doorstep",
          description: "A wallet that checks before you sign",
          url: window.location.origin,
          icons: [`${window.location.origin}/apple-icon.png`],
        },
        siwx: signInWith({
          has: (kind) => connectedAddress(kind) !== null,
          active: activeKind,
        }),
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

/** The account that the wallet offers right now, which can be another one than the one that is signed in. */
export const connectedAddress = (kind?: Kind): Address | null => toAddress(appKit?.getAddress(kind && NAMESPACE[kind]));
export const subscribeAccounts = (listener: () => void) => appKit?.subscribeAccount(listener) ?? (() => {});
export const walletInfo = (kind: Kind) => appKit?.getWalletInfo(NAMESPACE[kind]);

/** AppKit's window is about one account at a time. */
function activeKind(): Kind {
  return appKit?.getCaipAddress()?.startsWith("solana:") ? "solana" : "evm";
}

/** Shows the wallets to choose from, or the account if there already is one. With two of them, `kind` says which. */
export async function openWalletWindow(kind?: Kind) {
  if (kind && kind !== activeKind()) await turnTo(kind);
  await appKit?.open();
}

/** Shows the wallets to choose from, also when AppKit still remembers one that is locked. */
export const openWalletList = (kind?: Kind) => appKit?.open({ view: "Connect", ...(kind && { namespace: NAMESPACE[kind] }) });

/** Asks for the signature again. AppKit does this by itself after connecting. The view is missing from its types. */
export const openSignIn = () => appKit?.open({ view: "SIWXSignMessage" } as never);

/** Changes to the other account, without asking the wallet for anything. */
async function turnTo(kind: Kind) {
  const network = appKit?.getCaipNetwork(NAMESPACE[kind]) ?? (kind === "solana" ? SOLANA.solana : forEvm[0]);
  await appKit?.switchNetwork(network);
}

const other = (kind: Kind): Kind => (kind === "evm" ? "solana" : "evm");

/** Adds an account of the other kind to the one that is signed in. */
export async function addAccount(kind: Kind) {
  let wasOpen = false;
  const stop = appKit?.subscribeState((state) => {
    if (state.open) wasOpen = true;
    if (state.open || !wasOpen) return;
    stop?.();
    // Somebody who did not sign after all goes on with the account that they had.
    if (!isSignedIn(kind) && isSignedIn(other(kind)) && connectedAddress(other(kind))) void turnTo(other(kind));
  });
  // Some wallets hand over both accounts at once. Then only the signature is missing.
  if (!connectedAddress(kind)) return openWalletList(kind);
  await turnTo(kind);
  await openSignIn();
}

/** Takes one account out of the session. The other one stays signed in. */
export async function removeAccount(kind: Kind) {
  const isLeft = connectedAddress(other(kind)) !== null;
  await close(kind);
  // WalletConnect has one connection for both accounts. Ending it would take the other one along.
  if (isLeft && appKit?.getProviderType(NAMESPACE[kind]) === "WALLET_CONNECT") return turnTo(other(kind));
  await appKit?.disconnect(NAMESPACE[kind]).catch(() => {});
  if (isLeft) await turnTo(other(kind));
}

/** Disconnects the wallet, which also ends the session. */
export async function signOut() {
  await appKit?.disconnect().catch(() => {});
  await close();
}

export const solanaSigner = (): SolanaSigner => ({
  async signTransaction(transaction) {
    const provider = appKit?.getProvider<Pick<SolanaSigner, "signTransaction">>("solana");
    if (!provider) throw new NotAccepted("Your Solana wallet is not connected. Nothing was sent. Connect it and try again.");
    return provider.signTransaction(transaction);
  },
  async switchTo(id) {
    // A wallet on a phone picks the networks when it connects. For any other one, the request would never reach it.
    const allowed = appKit?.getProvider<{ chains?: { id: unknown }[] }>("solana")?.chains ?? [];
    if (allowed.length > 0 && !allowed.some((network) => network.id === SOLANA[id].id)) {
      const remedy = isTestNetwork(id)
        ? "Turn on test networks in the wallet and connect it again. Some wallets for phones do not have them."
        : "Allow it in the wallet and connect again.";
      throw new NotAccepted(`Your wallet did not allow ${networkById(id).name} for this site. Nothing was sent. ${remedy}`);
    }
    await appKit?.switchNetwork(SOLANA[id], { throwOnFailure: true });
  },
});
