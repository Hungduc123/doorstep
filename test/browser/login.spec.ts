import { expect, test } from "./fixtures";
import { appKit, connect, newPerson, signIn, stranger } from "./person";
import { TestWallet } from "./test-wallet";

test("lets somebody in who connects and signs", async ({ page, context }) => {
  const me = stranger();
  const wallet = await TestWallet.install(page, me);
  await connect(page);
  await expect(page.getByText("These are the tiles of your address.")).toBeVisible();
  await appKit(page).getByRole("button", { name: "Sign", exact: true }).click();
  await expect(page).toHaveURL(/\/wallet$/);
  await expect(page.getByRole("list", { name: "Your address" })).toContainText(`${me.address.slice(0, 6)}…${me.address.slice(-4)}`);

  const cookie = (await context.cookies()).find(({ name }) => name === "doorstep");
  expect(cookie).toMatchObject({ httpOnly: true, sameSite: "Lax" });
  expect(wallet.requests.filter(({ method }) => method === "personal_sign")).toHaveLength(1);

  await page.reload();
  await expect(page).toHaveURL(/\/wallet$/);
  await page.goto("/");
  await expect(page).toHaveURL(/\/wallet$/);
});

test("lets nobody in without a signature", async ({ page, context }) => {
  await page.goto("/wallet/history");
  await expect(page).toHaveURL(/\/$/);

  const wallet = await TestWallet.install(page, stranger());
  wallet.signIn = "decline";
  await connect(page);
  await appKit(page).getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("button", { name: "Connect wallet" })).toBeVisible();
  await page.goto("/wallet");
  await expect(page).toHaveURL(/\/$/);
  expect(await context.request.get("/api/tokens?address=0x9f91DA9b434813122606F5E8961296a80622dA61").then((answer) => answer.status())).toBe(401);
});

test("does not ask again when the wallet changes networks", async ({ page }) => {
  const wallet = await TestWallet.install(page, stranger());
  await signIn(page);
  for (const chainId of [10, 777]) {
    wallet.chainId = chainId;
    await wallet.emit("chainChanged", `0x${chainId.toString(16)}`);
    await page.waitForTimeout(500);
    await expect(appKit(page).getByRole("button", { name: "Sign", exact: true })).toBeHidden();
  }
  await expect(page).toHaveURL(/\/wallet$/);
  expect(wallet.requests.filter(({ method }) => method === "personal_sign")).toHaveLength(1);
});

test("signs out, and forgets the session", async ({ page, context }) => {
  await TestWallet.install(page, await newPerson());
  await signIn(page);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("button", { name: "Connect wallet" })).toBeVisible();
  expect((await context.cookies()).filter(({ name }) => name === "doorstep")).toEqual([]);
  await page.reload();
  await expect(page.getByRole("button", { name: "Connect wallet" })).toBeVisible();
});

test("signs out from AppKit's own window too", async ({ page }) => {
  await TestWallet.install(page, stranger());
  await signIn(page);
  await page.getByRole("button", { name: /^Account/ }).click();
  await appKit(page).getByText("Disconnect").click();
  await expect(page).toHaveURL(/\/$/);
});
