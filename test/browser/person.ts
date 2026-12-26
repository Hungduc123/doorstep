import type { Page } from "@playwright/test";
import { type Address, encodeFunctionData, erc20Abi, keccak256, parseEther, parseUnits, stringToHex } from "viem";
import { type PrivateKeyAccount, privateKeyToAccount } from "viem/accounts";
import { people } from "../support/chain";
import { testUSD } from "../support/contracts";
import { expect } from "./fixtures";
import { chain } from "./test-wallet";
import { USDC } from "./world";

export const usd = (amount: string) => parseUnits(amount, 6);
export const usdcOf = (owner: Address) =>
  chain.readContract({ address: USDC, abi: erc20Abi, functionName: "balanceOf", args: [owner] });

/** Runs a function of the test token as Anvil's first account. */
export async function onToken(functionName: "mint" | "burn" | "setPaused", args: unknown[]) {
  const data = encodeFunctionData({ abi: testUSD.abi, functionName, args } as never);
  const hash = await chain.sendTransaction({ account: people.owner, to: USDC, data });
  await chain.waitForTransactionReceipt({ hash });
}

let next = 1;
export const stranger = (): PrivateKeyAccount => privateKeyToAccount(keccak256(stringToHex(`person ${process.pid} ${next++}`)));

/** Somebody nobody has seen before, with 5 ETH and 1,000 USDC, so that tests do not get in each other's way. */
export async function newPerson(): Promise<PrivateKeyAccount> {
  const person = stranger();
  await chain.impersonateAccount({ address: person.address });
  await chain.setBalance({ address: person.address, value: parseEther("5") });
  await onToken("mint", [person.address, usd("1000")]);
  return person;
}

/** Everything in AppKit's own window. */
export const appKit = (page: Page) => page.locator("w3m-modal");

export async function connect(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Connect wallet" }).click();
  await appKit(page).getByText("Test Wallet").click();
}

export async function signIn(page: Page) {
  await connect(page);
  await appKit(page).getByRole("button", { name: "Sign", exact: true }).click();
  await expect(page).toHaveURL(/\/wallet$/);
}
