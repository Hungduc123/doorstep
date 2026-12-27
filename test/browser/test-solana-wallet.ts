import type { Page } from "@playwright/test";
import {
  getAddressEncoder,
  getTransactionDecoder,
  getTransactionEncoder,
  type KeyPairSigner,
  partiallySignTransaction,
  signBytes,
} from "@solana/kit";

type Ask = "connect" | "signMessage" | "signTransaction";

/** A browser wallet for Solana that announces itself the way real ones do (Wallet Standard). */
export class TestSolanaWallet {
  readonly requests: { method: Ask; chain?: string }[] = [];
  /** What the person does with the next transaction. */
  answer: "approve" | "decline" = "approve";

  private constructor(private readonly owner: KeyPairSigner) {}

  /** `chains`: the networks that the wallet knows. */
  static async install(page: Page, owner: KeyPairSigner, chains = ["solana:mainnet", "solana:devnet"]): Promise<TestSolanaWallet> {
    const wallet = new TestSolanaWallet(owner);
    await page.exposeFunction("testSolanaWallet", async (method: Ask, bytes: number[], chain?: string) => {
      wallet.requests.push({ method, ...(chain && { chain }) });
      return wallet.#handle(method, Uint8Array.from(bytes));
    });
    await page.addInitScript(announce, { address: owner.address, publicKey: Array.from(getAddressEncoder().encode(owner.address)), chains });
    return wallet;
  }

  async #handle(method: Ask, bytes: Uint8Array): Promise<number[] | null> {
    const { keyPair } = this.owner;
    if (method === "signMessage") return Array.from(await signBytes(keyPair.privateKey, bytes));
    if (method === "signTransaction") {
      if (this.answer === "decline") return null;
      const signed = await partiallySignTransaction([keyPair], getTransactionDecoder().decode(bytes));
      return Array.from(getTransactionEncoder().encode(signed));
    }
    return [];
  }

  count = (method: Ask) => this.requests.filter((request) => request.method === method).length;
}

declare global {
  interface Window {
    testSolanaWallet(method: Ask, bytes: number[], chain?: string): Promise<number[] | null>;
  }
}

/** Runs inside the page, before the app. */
function announce({ address, publicKey, chains }: { address: string; publicKey: number[]; chains: string[] }) {
  type Input = { message: Uint8Array; transaction: Uint8Array; chain: string };
  const account = { address, publicKey: Uint8Array.from(publicKey), chains, features: ["solana:signMessage", "solana:signTransaction"] };
  const wallet = {
    version: "1.0.0",
    name: "Test Solana Wallet",
    icon: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1 1'%3E%3Cpath fill='%23946' d='M0 0h1v1H0z'/%3E%3C/svg%3E",
    chains,
    accounts: [] as (typeof account)[],
    features: {
      "standard:connect": {
        version: "1.0.0",
        async connect() {
          await window.testSolanaWallet("connect", []);
          wallet.accounts = [account];
          return { accounts: wallet.accounts };
        },
      },
      "standard:disconnect": { version: "1.0.0", disconnect: async () => void (wallet.accounts = []) },
      "standard:events": { version: "1.0.0", on: () => () => {} },
      "solana:signMessage": {
        version: "1.1.0",
        signMessage: async ({ message }: Input) => [
          { signedMessage: message, signature: Uint8Array.from((await window.testSolanaWallet("signMessage", Array.from(message)))!) },
        ],
      },
      "solana:signTransaction": {
        version: "1.0.0",
        supportedTransactionVersions: ["legacy", 0],
        async signTransaction({ transaction, chain }: Input) {
          const signed = await window.testSolanaWallet("signTransaction", Array.from(transaction), chain);
          if (!signed) throw new Error("User rejected the request.");
          return [{ signedTransaction: Uint8Array.from(signed) }];
        },
      },
    },
  };
  const register = ({ register: add }: { register(wallet: unknown): void }) => add(wallet);
  window.addEventListener("wallet-standard:app-ready", (event) => register((event as CustomEvent).detail));
  window.dispatchEvent(new CustomEvent("wallet-standard:register-wallet", { detail: register }));
}
