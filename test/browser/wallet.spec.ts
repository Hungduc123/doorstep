import type { Page } from "@playwright/test";
import { type Address, encodeFunctionData, erc20Abi, parseEther, parseGwei, parseUnits } from "viem";
import { mainnet, sepolia } from "viem/chains";
import { people } from "../support/chain";
import { testUSD } from "../support/contracts";
import { expect, test } from "./fixtures";
import { chain, TestWallet } from "./test-wallet";
import { USDC } from "./world";

const usd = (amount: string) => parseUnits(amount, 6);
const usdcOf = (owner: Address) =>
  chain.readContract({ address: USDC, abi: erc20Abi, functionName: "balanceOf", args: [owner] });

/** Runs a function of the test token as Anvil's first account. */
async function onToken(functionName: "mint" | "burn" | "setPaused", args: unknown[]) {
  const data = encodeFunctionData({ abi: testUSD.abi, functionName, args } as never);
  const hash = await chain.sendTransaction({ account: people.owner, to: USDC, data });
  await chain.waitForTransactionReceipt({ hash });
}

/** A person nobody has seen before, with 5 ETH and 1,000 USDC, so that tests do not get in each other's way. */
let next = 1;
async function newPerson(): Promise<Address> {
  const address: Address = `0x${(0xd00d_0000 + next++).toString(16).padStart(40, "7")}`;
  await chain.impersonateAccount({ address });
  await chain.setBalance({ address, value: parseEther("5") });
  await onToken("mint", [address, usd("1000")]);
  return address;
}

async function connect(page: Page) {
  await page.getByRole("button", { name: "Connect wallet" }).click();
  await page.getByRole("button", { name: "Test Wallet" }).click();
  await expect(page.getByRole("button", { name: "Disconnect" })).toBeVisible();
}

async function fill(page: Page, { amount, to, token = "USDC on Base Sepolia" }: { amount: string; to: Address; token?: string }) {
  await page.getByLabel("Token", { exact: true }).selectOption({ label: token });
  await page.getByLabel("Amount").fill(amount);
  await page.getByLabel("To", { exact: true }).fill(to);
}

const send = (page: Page) => page.getByRole("button", { name: /^Send \d/ });
const heading = (page: Page, name: string) => page.getByRole("heading", { name, exact: true });
const usdcRow = (page: Page) => page.getByRole("button", { name: /^Send USDC/ });

/** Waits for the result of the check, like a person would, and then sends. */
async function pressSend(page: Page) {
  await expect(page.getByRole("row", { name: /^Network fee/ })).toBeVisible();
  await send(page).click();
}

test("sends a token for real", async ({ page }) => {
  const [me, friend] = [await newPerson(), await newPerson()];
  const wallet = await TestWallet.install(page, me);
  await page.goto("/");
  await connect(page);

  await expect(usdcRow(page)).toHaveAccessibleName(/You have 1,000$/);
  await expect(page.getByRole("region", { name: "Tokens" }).getByText("$1,500.00").first()).toBeVisible();

  await fill(page, { amount: "250", to: friend });
  await page.getByLabel("Save it as").fill("Friend");
  await expect(page.getByRole("row", { name: /^You 1,000 750 USDC/ })).toBeVisible();
  await expect(page.getByRole("row", { name: /1,000 1,250 USDC$/ })).toBeVisible();
  await pressSend(page);
  await expect(heading(page, "Delivered")).toBeVisible({ timeout: 15_000 });

  expect(await usdcOf(me)).toBe(usd("750"));
  expect(await usdcOf(friend)).toBe(usd("1250"));
  expect(wallet.sent()).toHaveLength(1);
  await expect(page.getByRole("link", { name: "Show on Basescan" }).first()).toHaveAttribute(
    "href",
    /^https:\/\/sepolia\.basescan\.org\/tx\/0x[0-9a-f]{64}$/,
  );
  await expect(usdcRow(page)).toHaveAccessibleName(/You have 750$/);
  await expect(page.getByRole("region", { name: "Sent" })).toContainText("250 USDC to Friend");
});

test("sends all ETH and still pays the fee", async ({ page }) => {
  const [me, friend] = [await newPerson(), await newPerson()];
  await TestWallet.install(page, me);
  await page.goto("/");
  await connect(page);
  await fill(page, { amount: "1", to: friend, token: "ETH on Base Sepolia" });
  await page.getByRole("button", { name: "Use all" }).click();
  await expect(page.getByLabel("Amount")).toHaveValue(/^4\.99/);
  await pressSend(page);
  await expect(heading(page, "Delivered")).toBeVisible({ timeout: 15_000 });
  expect(await chain.getBalance({ address: friend })).toBeGreaterThan(parseEther("9.99"));
});

test("sends nothing when the person declines", async ({ page }) => {
  const [me, friend] = [await newPerson(), await newPerson()];
  const wallet = await TestWallet.install(page, me);
  wallet.answer = "decline";
  await page.goto("/");
  await connect(page);
  await fill(page, { amount: "10", to: friend });
  await pressSend(page);
  await expect(page.getByText("You declined in your wallet")).toBeVisible();
  expect(await usdcOf(me)).toBe(usd("1000"));
});

test("asks the wallet to switch networks first", async ({ page }) => {
  const [me, friend] = [await newPerson(), await newPerson()];
  const wallet = await TestWallet.install(page, me, mainnet.id);
  await page.goto("/");
  await connect(page);
  await fill(page, { amount: "10", to: friend });
  await pressSend(page);
  await expect(heading(page, "Delivered")).toBeVisible({ timeout: 15_000 });
  const methods = wallet.requests.map(({ method }) => method);
  expect(methods.indexOf("wallet_switchEthereumChain")).toBeGreaterThan(-1);
  expect(methods.indexOf("wallet_switchEthereumChain")).toBeLessThan(methods.indexOf("eth_sendTransaction"));
  expect(wallet.chainId).toBe(84532);
});

test("does not open the wallet when something changed since the check", async ({ page }) => {
  const [me, friend] = [await newPerson(), await newPerson()];
  const wallet = await TestWallet.install(page, me);
  await page.goto("/");
  await connect(page);
  await fill(page, { amount: "900", to: friend });
  await expect(send(page)).toBeVisible();
  await expect(page.getByRole("row", { name: /^Network fee/ })).toBeVisible();

  await onToken("burn", [me, usd("500")]);
  await send(page).click();
  await expect(page.getByText("Something changed since you looked")).toBeVisible();
  await expect(page.getByText("This transfer would fail")).toBeVisible();
  await expect(page.getByRole("button", { name: "This cannot be sent" })).toBeVisible();
  expect(wallet.sent()).toEqual([]);
});

test.describe("while the network is slow", () => {
  test.beforeEach(() => chain.setAutomine(false));
  test.afterEach(async () => {
    await chain.setAutomine(true);
    await chain.mine({ blocks: 1 });
  });

  test("picks a transfer up again after the page was closed", async ({ page }) => {
    await chain.setAutomine(true);
    const [me, friend] = [await newPerson(), await newPerson()];
    await chain.setAutomine(false);
    await TestWallet.install(page, me);
    await page.goto("/");
    await connect(page);
    await fill(page, { amount: "10", to: friend });
    await pressSend(page);
    await expect(page.getByText("On its way on Base Sepolia")).toBeVisible();

    await page.reload();
    const sent = page.getByRole("region", { name: "Sent" }).getByRole("listitem");
    await expect(sent).toContainText("On its way");
    await chain.mine({ blocks: 1 });
    await expect(sent).toContainText("Delivered", { timeout: 15_000 });
    await expect(usdcRow(page)).toHaveAccessibleName(/You have 990$/, { timeout: 15_000 });
  });

  test("follows a transfer that is sped up in the wallet", async ({ page }) => {
    await chain.setAutomine(true);
    const [me, friend] = [await newPerson(), await newPerson()];
    await chain.setAutomine(false);
    await TestWallet.install(page, me);
    await page.goto("/");
    await connect(page);
    await fill(page, { amount: "10", to: friend });
    await pressSend(page);
    const link = page.getByRole("link", { name: "Show on Basescan" }).first();
    const before = (await link.getAttribute("href"))!;
    const hash = before.split("/").pop() as `0x${string}`;
    await page.waitForTimeout(1_500);

    const { nonce, to, input } = await chain.getTransaction({ hash });
    const faster = await chain.sendTransaction({
      account: me,
      to,
      data: input,
      nonce,
      maxFeePerGas: parseGwei("90"),
      maxPriorityFeePerGas: parseGwei("80"),
    });
    await chain.mine({ blocks: 1 });
    await expect(heading(page, "Delivered")).toBeVisible({ timeout: 15_000 });
    await expect(link).toHaveAttribute("href", new RegExp(`${faster}$`));
    expect(await usdcOf(friend)).toBe(usd("1010"));
  });
});

test("never sends real tokens unless the site allows it", async ({ page }) => {
  const me = await newPerson();
  await TestWallet.install(page, me);
  await page.goto("/");
  await connect(page);
  const tokens = page.getByRole("region", { name: "Tokens" });
  await expect(tokens.getByText("Ether on Ethereum")).toBeVisible();
  await expect(tokens.getByRole("button", { name: /Ether on Ethereum/ })).toBeHidden();
  await expect(page.getByLabel("Token", { exact: true }).getByRole("option")).toHaveText(["ETH on Base Sepolia", "USDC on Base Sepolia"]);
});

test("points to test money when there is none", async ({ page }) => {
  const me: Address = "0x7777777777777777777777777777777777777777";
  await TestWallet.install(page, me);
  await page.goto("/");
  await connect(page);
  await expect(page.getByText("Sending works on test networks only")).toBeVisible();
  await expect(page.getByRole("link", { name: "Alchemy faucets" })).toBeVisible();
});

test("starts over when the person changes accounts", async ({ page }) => {
  const [me, other, friend] = [await newPerson(), await newPerson(), await newPerson()];
  const wallet = await TestWallet.install(page, me);
  await page.goto("/");
  await connect(page);
  await fill(page, { amount: "250", to: friend });
  await wallet.use(other);
  await expect(page.getByLabel("Amount")).toHaveValue("");
  await expect(page.getByLabel("To", { exact: true })).toHaveValue("");

  await page.getByRole("button", { name: "Disconnect" }).click();
  await expect(page.getByText("Example wallet").first()).toBeVisible();
});

test("connects to a wallet on a network it does not know", async ({ page }) => {
  await TestWallet.install(page, await newPerson(), 777);
  await page.goto("/");
  await connect(page);
  await expect(usdcRow(page)).toBeVisible();
});

test("says which wallets it knows when there is none", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Connect wallet" }).click();
  const dialog = page.getByRole("dialog", { name: "Connect wallet" });
  await expect(dialog).toContainText("There is no wallet in this browser.");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("button", { name: "Connect wallet" })).toBeFocused();
});

test.describe("when Alchemy does not answer", () => {
  // The browser logs every failed request as an error. Here that is the point.
  test.use({ allowErrors: /status of 50\d/ });

  test("says what to do about a missing key", async ({ page }) => {
    await TestWallet.install(page, await newPerson());
    await page.route("**/api/tokens*", (route) => route.fulfill({ status: 503, json: { problem: "missing-key" } }));
    await page.goto("/");
    await connect(page);
    await expect(page.getByText("This site has no Alchemy key yet")).toBeVisible();
    await expect(page.getByText("You can send as soon as your tokens have loaded.")).toBeVisible();
  });

  test("lets the person try again", async ({ page }) => {
    await TestWallet.install(page, await newPerson());
    let down = true;
    await page.route("**/api/tokens*", (route) => (down ? route.fulfill({ status: 502, json: { problem: "unreachable" } }) : route.continue()));
    await page.goto("/");
    await connect(page);
    await expect(page.getByText("Your tokens did not load")).toBeVisible({ timeout: 15_000 });
    down = false;
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(usdcRow(page)).toBeVisible();
  });
});

test.describe("when the network does not answer", () => {
  test.use({ allowErrors: /ERR_FAILED/ });

test("does not send a transfer that could not be checked", async ({ page }) => {
  const [me, friend] = [await newPerson(), await newPerson()];
  const wallet = await TestWallet.install(page, me, sepolia.id);
  await page.goto("/");
  await connect(page);
  await page.route("**/api/rpc/**", (route) => route.abort());
  await fill(page, { amount: "10", to: friend });
  await expect(page.getByText("This transfer could not be checked")).toBeVisible({ timeout: 20_000 });
  await send(page).click();
  await expect(heading(page, "Sending")).toBeHidden();
  expect(wallet.sent()).toEqual([]);
});
});
