import type { Page } from "@playwright/test";
import { type Address, createTestClient, type Hash, type Hex, hexToString, http, numberToHex, publicActions, walletActions } from "viem";
import type { PrivateKeyAccount } from "viem/accounts";
import { baseSepolia } from "viem/chains";
import { CHAIN_PORT } from "./world";

export const chain = createTestClient({
  chain: { ...baseSepolia, contracts: undefined },
  mode: "anvil",
  transport: http(`http://127.0.0.1:${CHAIN_PORT}`),
  cacheTime: 0,
  pollingInterval: 50,
})
  .extend(publicActions)
  .extend(walletActions);

type Request = { method: string; params?: unknown[] };

/**
 * A browser wallet that announces itself the way real ones do (EIP-6963). Its
 * accounts live in Anvil, so an approved transaction really happens.
 */
export class TestWallet {
  readonly requests: Request[] = [];
  /** What the person does with the next transaction. */
  answer: "approve" | "decline" | (() => Promise<void>) = "approve";
  /** What the person does when the site asks to sign in. */
  signIn: "approve" | "decline" = "approve";
  #connected = false;

  private constructor(
    private readonly page: Page,
    public owner: PrivateKeyAccount,
    public chainId: number,
  ) {}

  get account(): Address {
    return this.owner.address;
  }

  static async install(page: Page, account: PrivateKeyAccount, chainId: number = baseSepolia.id): Promise<TestWallet> {
    const wallet = new TestWallet(page, account, chainId);
    await page.exposeFunction("testWallet", async (request: Request) => {
      wallet.requests.push(request);
      try {
        return { result: await wallet.#handle(request) };
      } catch (error) {
        const { code = -32603, message } = error as { code?: number; message: string };
        return { error: { code, message } };
      }
    });
    await page.addInitScript(announce);
    return wallet;
  }

  async #handle({ method, params = [] }: Request): Promise<unknown> {
    switch (method) {
      case "eth_chainId":
        return numberToHex(this.chainId);
      case "eth_accounts":
        return this.#connected ? [this.account] : [];
      case "eth_requestAccounts":
        this.#connected = true;
        return [this.account];
      case "wallet_requestPermissions":
        this.#connected = true;
        return [
          { parentCapability: "eth_accounts", caveats: [{ type: "restrictReturnedAccounts", value: [this.account] }] },
        ];
      case "wallet_revokePermissions":
        this.#connected = false;
        return null;
      case "wallet_switchEthereumChain":
        this.chainId = Number((params[0] as { chainId: string }).chainId);
        await this.emit("chainChanged", numberToHex(this.chainId));
        return null;
      case "personal_sign": {
        if (this.signIn === "decline") throw Object.assign(new Error("User rejected the request."), { code: 4001 });
        return this.owner.signMessage({ message: hexToString(params[0] as Hex) });
      }
      case "eth_sendTransaction": {
        if (this.answer === "decline") throw Object.assign(new Error("User rejected the request."), { code: 4001 });
        if (typeof this.answer === "function") await this.answer();
        return chain.request({ method, params } as never) as Promise<Hash>;
      }
      default:
        throw Object.assign(new Error(`${method} is not supported`), { code: 4200 });
    }
  }

  /** Forgets the site, like a wallet that is locked or removed. */
  lock() {
    this.#connected = false;
  }

  async use(owner: PrivateKeyAccount) {
    this.owner = owner;
    await this.emit("accountsChanged", [owner.address]);
  }

  emit(event: string, value: unknown) {
    return this.page.evaluate(([name, detail]) => window.emitFromTestWallet(name as string, detail), [event, value]);
  }

  sent(): Request[] {
    return this.requests.filter(({ method }) => method === "eth_sendTransaction");
  }
}

declare global {
  interface Window {
    testWallet(request: Request): Promise<{ result?: unknown; error?: { code: number; message: string } }>;
    emitFromTestWallet(event: string, value: unknown): void;
  }
}

/** Runs inside the page, before the app. */
function announce() {
  type Listener = (value: unknown) => void;
  const listeners = new Map<string, Set<Listener>>();
  const provider = {
    async request(request: Request) {
      const { result, error } = await window.testWallet(request);
      if (error) throw Object.assign(new Error(error.message), { code: error.code });
      return result;
    },
    on(event: string, listener: Listener) {
      listeners.set(event, (listeners.get(event) ?? new Set()).add(listener));
    },
    removeListener: (event: string, listener: Listener) => listeners.get(event)?.delete(listener),
  };
  window.emitFromTestWallet = (event, value) => listeners.get(event)?.forEach((listener) => listener(value));

  const icon = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1 1'%3E%3Cpath fill='%23246' d='M0 0h1v1H0z'/%3E%3C/svg%3E";
  const info = { uuid: "00000000-0000-4000-8000-000000000001", name: "Test Wallet", rdns: "test.wallet", icon };
  const say = () =>
    window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail: Object.freeze({ info, provider }) }));
  window.addEventListener("eip6963:requestProvider", say);
  say();
}
