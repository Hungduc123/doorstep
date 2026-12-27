import type { Page } from "@playwright/test";
import { generateKeyPairSigner } from "@solana/kit";
import { expect, test } from "./fixtures";
import { appKit, newPerson, showNetwork, signIn } from "./person";
import { TestSolanaWallet } from "./test-solana-wallet";
import { TestWallet } from "./test-wallet";

const short = (address: string) => `${address.slice(0, 4)}…${address.slice(-4)}`;
const row = (page: Page, name: string) => page.getByRole("region", { name: "Tokens" }).getByRole("button", { name });

/** Chooses the wallet in AppKit's window, and signs. */
async function chooseAndSign(page: Page) {
  await appKit(page).getByText("Test Solana Wallet").click();
  await appKit(page).getByRole("button", { name: "Sign", exact: true }).click();
}

async function signInOnSolana(page: Page) {
  await showNetwork(page, "solana-devnet");
  await page.goto("/");
  await page.getByRole("button", { name: "Connect wallet" }).click();
  await chooseAndSign(page);
  await expect(page).toHaveURL(/\/wallet$/);
}

async function pickNetwork(page: Page, name: string) {
  await page.getByRole("combobox", { name: "Network" }).click();
  await page.getByRole("option", { name, exact: true }).click();
}

async function fill(page: Page, to: string) {
  await row(page, "Solana on Solana Devnet").click();
  await page.getByLabel("To", { exact: true }).fill(to);
  await page.getByLabel("Amount").fill("0.5");
  await expect(page.getByRole("row", { name: /^Network fee/ })).toBeVisible();
}

test("sends SOL for real, signed by the wallet and sent by this site", async ({ page }) => {
  const [me, friend] = [await generateKeyPairSigner(), await generateKeyPairSigner()];
  const wallet = await TestSolanaWallet.install(page, me);
  await signInOnSolana(page);
  expect(wallet.count("signMessage")).toBe(1);
  await expect(page.getByRole("list", { name: "Your address" })).toContainText(short(me.address));

  await fill(page, friend.address);
  await page.getByLabel("Save it as").fill("Friend");
  await expect(page.getByRole("row", { name: "You 2 1.5 SOL" })).toBeVisible();
  await page.getByRole("button", { name: /^Send 0\.5 SOL/ }).click();
  await expect(page.getByRole("heading", { name: "Delivered" })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("link", { name: "Show on Solscan" }).first()).toHaveAttribute("href", /^https:\/\/solscan\.io\/tx\/[1-9A-Za-z]{64,90}\?cluster=devnet$/);
  await expect(row(page, "Solana on Solana Devnet")).toHaveAccessibleName(/You have 1\.5$/);
  // The wallet looks at a transaction on the network that it is for.
  expect(wallet.requests.filter(({ method }) => method === "signTransaction")).toEqual([{ method: "signTransaction", chain: "solana:devnet" }]);

  await page.getByRole("link", { name: "History" }).first().click();
  await expect(page.getByRole("button", { name: /^To Friend SOL on Solana Devnet −0\.5/ })).toHaveCount(1);
  await page.reload();
  await expect(page.getByRole("button", { name: /^To Friend SOL on Solana Devnet −0\.5/ })).toHaveCount(1);
});

test("sends nothing when the person declines, or when the address is of the other kind", async ({ page }) => {
  const [me, friend] = [await generateKeyPairSigner(), await generateKeyPairSigner()];
  const wallet = await TestSolanaWallet.install(page, me);
  wallet.answer = "decline";
  await signInOnSolana(page);
  await fill(page, friend.address);
  await page.getByRole("button", { name: /^Send 0\.5 SOL/ }).click();
  await expect(page.getByText("You declined in your wallet")).toBeVisible();

  await page.getByLabel("To", { exact: true }).fill("0x9f91DA9b434813122606F5E8961296a80622dA61");
  await page.getByLabel("Amount").focus();
  await page.getByRole("button", { name: "Send SOL", exact: true }).click();
  await expect(page.getByLabel("To", { exact: true })).toBeFocused();
  expect(wallet.count("signTransaction")).toBe(1);
  await expect(row(page, "Solana on Solana Devnet")).toHaveAccessibleName(/You have 2$/);
});

test("says so when the wallet does not allow the network, instead of asking it", async ({ page }) => {
  const [me, friend] = [await generateKeyPairSigner(), await generateKeyPairSigner()];
  const wallet = await TestSolanaWallet.install(page, me, ["solana:mainnet"]);
  await signInOnSolana(page);
  await fill(page, friend.address);
  await page.getByRole("button", { name: /^Send 0\.5 SOL/ }).click();
  await expect(page.getByText("Your wallet did not allow Solana Devnet for this site. Nothing was sent.")).toBeVisible();
  expect(wallet.count("signTransaction")).toBe(0);
});

test("sends an NFT, which then leaves the wall", async ({ page }) => {
  const [me, friend] = [await generateKeyPairSigner(), await generateKeyPairSigner()];
  const wallet = await TestSolanaWallet.install(page, me);
  await signInOnSolana(page);
  await pickNetwork(page, "Solana Devnet");
  await page.getByRole("link", { name: "NFTs" }).first().click();
  const wall = page.getByRole("region", { name: "NFTs" });
  await expect(wall.getByRole("button", { name: "Phoenix Kite from No collection on Solana Devnet" })).toBeVisible();
  await expect(page.getByText("Core NFT on Solana Devnet")).toBeVisible();
  await expect(page.getByRole("button", { name: "Copy the address" }).last()).toBeVisible();

  await page.getByRole("button", { name: "Send", exact: true }).click();
  await page.getByLabel("To", { exact: true }).fill(friend.address);
  await expect(page.getByRole("row", { name: "You 1 0" })).toBeVisible();
  await page.getByRole("button", { name: "Send Phoenix Kite" }).click();
  await expect(page.getByRole("heading", { name: "Delivered" })).toBeVisible({ timeout: 15_000 });
  expect(wallet.requests.filter(({ method }) => method === "signTransaction")).toEqual([{ method: "signTransaction", chain: "solana:devnet" }]);
  await expect(wall.getByText("You have no NFTs on Solana Devnet.")).toBeVisible();

  await page.getByRole("link", { name: "History" }).first().click();
  await expect(page.getByRole("button", { name: /^To .* Phoenix Kite on Solana Devnet −1/ })).toHaveCount(1);
  await page.reload();
  await page.getByRole("button", { name: /^To .* Phoenix Kite on Solana Devnet −1/ }).click();
  await expect(page.getByRole("heading", { name: "Sent" })).toBeVisible();
});

test("adds an account on Solana to the one that is there, and takes it away again", async ({ page }) => {
  const [me, onSolana] = [await newPerson(), await generateKeyPairSigner()];
  await TestWallet.install(page, me);
  await TestSolanaWallet.install(page, onSolana);
  await showNetwork(page, "solana-devnet");
  await signIn(page);
  const mine = page.getByRole("list", { name: /^Your address/ });
  await expect(mine.getByRole("listitem")).toHaveCount(1);
  await expect(row(page, "Ether on Base Sepolia")).toBeVisible();

  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByRole("dialog", { name: "Settings" }).getByRole("button", { name: "Connect a Solana account" }).click();
  await chooseAndSign(page);
  await expect(mine.getByRole("listitem")).toHaveCount(2);
  await expect(mine).toContainText(short(onSolana.address));
  await expect(row(page, "Solana on Solana Devnet")).toBeVisible();
  await expect(row(page, "Ether on Base Sepolia")).toBeVisible();

  // The header is about the account that works on the network, and so is AppKit's window.
  const account = page.getByRole("button", { name: /^Account / });
  const onEthereum = `${me.address.slice(0, 6)}…${me.address.slice(-4)}`;
  await expect(account).toHaveAccessibleName(`Account ${onEthereum}`);
  await pickNetwork(page, "Solana Devnet");
  await expect(account).toHaveAccessibleName(`Account ${short(onSolana.address)}`);
  await account.click();
  await expect(appKit(page).getByText(onSolana.address.slice(0, 4)).first()).toBeVisible();
  await page.keyboard.press("Escape");
  await pickNetwork(page, "Base Sepolia");
  await expect(account).toHaveAccessibleName(`Account ${onEthereum}`);
  await pickNetwork(page, "All networks");

  // Both are still there after a reload, without another signature.
  await page.reload();
  await expect(mine.getByRole("listitem")).toHaveCount(2);

  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByRole("button", { name: "Remove the account on Solana" }).click();
  await expect(mine.getByRole("listitem")).toHaveCount(1);
  await expect(row(page, "Solana on Solana Devnet")).toHaveCount(0);
  await expect(row(page, "Ether on Base Sepolia")).toBeVisible();
});
