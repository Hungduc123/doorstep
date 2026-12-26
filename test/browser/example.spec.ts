import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";

const MAI = "0x9f91DA9b434813122606F5E8961296a80622dA61";
const NOT_MAI = "0x9f91C721a4400Ac4C0096d506E352580da33dA61";

const send = (page: Page) => page.getByRole("button", { name: /^Send \d/ });
const sendPanel = (page: Page) => page.locator("#send");
const tryCase = (page: Page, name: string) => page.getByLabel("Try", { exact: true }).selectOption(name);
const usdcRow = (page: Page) => page.getByRole("button", { name: /^Send USDC USD Coin on Base/ });

test.beforeEach(({ page }) => page.goto("/"));

test("shows a finished check without connecting anything", async ({ page }) => {
  const calls: string[] = [];
  page.on("request", (request) => request.url().includes("/api/") && calls.push(request.url()));

  await expect(page.getByRole("heading", { name: "What will happen" })).toBeVisible();
  await expect(page.getByRole("row", { name: "You 1,250 1,000 USDC" })).toBeVisible();
  await expect(page.getByRole("row", { name: "Mai 75 325 USDC" })).toBeVisible();
  await expect(send(page)).toHaveText("Send 250 USDC to Mai");
  expect(calls).toEqual([]);
});

test("is complete before any script runs", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto("/");
  await expect(page.getByRole("row", { name: "Mai 75 325 USDC" })).toBeVisible();
  await context.close();
});

test("delivers a transfer and updates the balances", async ({ page }) => {
  await send(page).click();
  await expect(page.getByRole("heading", { name: "Sending" })).toBeFocused();
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Delivered" })).toBeVisible();

  await expect(usdcRow(page)).toHaveAccessibleName(/You have 1,000 worth \$1,000\.00/);
  await expect(page.getByRole("region", { name: "Sent" }).getByRole("listitem")).toContainText(/250 USDC to Mai.*Delivered/);

  await page.getByRole("button", { name: "Send something else" }).click();
  await expect(page.getByLabel("Amount")).toHaveValue("");
  await expect(page.getByText("Who is it for?")).toBeVisible();
});

test("keeps the form when the person declines", async ({ page }) => {
  await send(page).click();
  await page.getByRole("button", { name: "Decline" }).click();
  await expect(page.getByText("You declined in your wallet")).toBeVisible();
  await expect(page.getByLabel("Amount")).toHaveValue("250");
  await expect(usdcRow(page)).toHaveAccessibleName(/You have 1,250/);
  await expect(page.getByText("Transfers from this browser show up here.")).toBeVisible();
});

for (const [button, title, detail] of [
  ["Approve, then speed it up", "Delivered", "Delivered on Base"],
  ["Approve, then cancel it", "Cancelled", "You cancelled it in your wallet."],
  ["Approve, but the network fails it", "Not delivered", "Your USDC did not move."],
] as const) {
  test(`${button}: ends as ${title}`, async ({ page }) => {
    await send(page).click();
    await page.getByRole("button", { name: button }).click();
    await expect(page.getByText("On its way on Base")).toBeVisible();
    await expect(page.getByRole("heading", { name: title })).toBeVisible();
    await expect(sendPanel(page).getByText(detail)).toBeVisible();
  });
}

test("warns about an address that only looks familiar", async ({ page }) => {
  await tryCase(page, "An address that only looks like Mai’s");
  await expect(page.getByText("This is not Mai’s address")).toBeVisible();
  await expect(sendPanel(page).locator("mark")).toHaveCount(60);

  // Nothing happens until the person has agreed.
  await send(page).click();
  await expect(page.getByLabel("I have read the warning and want to send this.")).toBeFocused();
  await expect(page.getByRole("heading", { name: "Sending" })).toBeHidden();

  await page.getByRole("button", { name: "Use Mai’s address" }).click();
  await expect(page.getByLabel("To", { exact: true })).toHaveValue(MAI);
  await expect(page.getByText("This is not Mai’s address")).toBeHidden();
});

test("asks again when the transfer changes after the person agreed", async ({ page }) => {
  await tryCase(page, "An address that only looks like Mai’s");
  const agree = page.getByLabel("I have read the warning and want to send this.");
  await agree.check();
  await page.getByLabel("Amount").fill("300");
  await expect(agree).not.toBeChecked();
});

test("does not send what cannot arrive", async ({ page }) => {
  for (const [name, title] of [
    ["A contract that refuses ETH", "This transfer would fail"],
    ["No ETH to pay the fee", "Not enough ETH for the fee"],
  ]) {
    await tryCase(page, name);
    await expect(page.getByText(title)).toBeVisible();
    const button = page.getByRole("button", { name: "This cannot be sent" });
    await expect(button).toHaveAttribute("aria-disabled", "true");
    // Playwright will not click a disabled button, but a person can try.
    await button.click({ force: true });
    await expect(page.getByRole("heading", { name: "Sending" })).toBeHidden();
  }
});

test("explains mistakes in the form and goes to the first one", async ({ page }) => {
  const amount = page.getByLabel("Amount");
  const to = page.getByLabel("To", { exact: true });

  await amount.fill("1,5");
  await to.fill(MAI.replace("4348", "4349"));
  await expect(page.getByText("At least one character in this address is wrong.")).toBeVisible();
  await page.getByRole("button", { name: "Send", exact: true }).last().click();
  await expect(amount).toBeFocused();
  await expect(page.getByText("Use a point for decimals")).toBeVisible();

  await amount.fill("2000");
  await expect(page.getByText("That is more than the 1,250 USDC you have.")).toBeVisible();
  await page.getByRole("button", { name: "Use all" }).click();
  await expect(amount).toHaveValue("1250");

  await to.fill(` ${MAI.toLowerCase()}\n`);
  await expect(send(page)).toHaveText("Send 1,250 USDC to Mai");
});

test("remembers a new address under a name", async ({ page }) => {
  await page.getByLabel("To", { exact: true }).fill("0x5560dDd04bE78E15223C9cD19a129e942A5d9dE0".toLowerCase());
  await page.getByLabel("Save it as").fill("Rent");
  await send(page).click();
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await page.getByRole("button", { name: "Send something else" }).click();
  await expect(page.getByRole("list", { name: "Saved addresses" }).getByRole("button")).toHaveText(["Mai", "Dad", "Exchange", "Rent"]);
});

test("hides tokens without a price until asked", async ({ page }) => {
  await expect(page.getByText("Claim your reward")).toBeHidden();
  await page.getByText("2 without a price").click();
  await expect(page.getByText("Claim your reward")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Send FREE/ })).toBeHidden();
});

test("fills the form from the token list", async ({ page }) => {
  await page.getByRole("button", { name: /^Send LINK/ }).click();
  await expect(page.getByLabel("Token", { exact: true })).toHaveValue(/^1:0x5149/);
  await expect(page.getByLabel("Amount")).toBeFocused();
});

test("lays other tiles for every address", async ({ page }) => {
  const tiles = () => sendPanel(page).evaluate((side) => getComputedStyle(side).getPropertyValue("--tile-image"));
  const before = await tiles();
  await page.getByLabel("To", { exact: true }).fill(NOT_MAI);
  expect(await tiles()).not.toBe(before);
  await page.getByLabel("To", { exact: true }).fill(MAI);
  expect(await tiles()).toBe(before);
});

test("works on a phone, one side at a time", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const views = page.getByRole("navigation", { name: "Views" });
  await expect(page.getByRole("heading", { name: "Tokens" })).toBeVisible();
  await expect(sendPanel(page)).toBeHidden();

  await page.getByRole("button", { name: /^Send LINK/ }).click();
  await expect(page.getByLabel("Amount")).toBeFocused();
  await expect(page.getByRole("heading", { name: "Tokens" })).toBeHidden();
  await views.getByRole("button", { name: "Tokens" }).click();
  await expect(sendPanel(page)).toBeHidden();

  for (const view of ["Tokens", "Send"]) {
    await views.getByRole("button", { name: view }).click();
    const [content, screen] = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
    expect(content).toBeLessThanOrEqual(screen);
  }

  // Both addresses have to fit next to each other, or nobody can compare them.
  await tryCase(page, "An address that only looks like Mai’s");
  for (const width of [390, 360, 320]) {
    await page.setViewportSize({ width, height: 640 });
    const spill = await sendPanel(page).locator("dd").evaluateAll((all) => all.map((dd) => dd.scrollWidth - dd.clientWidth));
    expect(spill, `${width} pixels wide`).toEqual([0, 0]);
  }
});

test("has no accessibility problems that a machine can find", async ({ page }) => {
  const scan = async () => (await new AxeBuilder({ page }).analyze()).violations.map(({ id, nodes }) => [id, nodes.map(({ html }) => html)]);
  await page.emulateMedia({ reducedMotion: "reduce" });

  expect(await scan()).toEqual([]);
  for (const name of ["An address that only looks like Mai’s", "A contract that refuses ETH"]) {
    await tryCase(page, name);
    expect(await scan(), name).toEqual([]);
  }
  await page.getByRole("button", { name: "Connect wallet" }).click();
  expect(await scan(), "dialog").toEqual([]);
  await page.keyboard.press("Escape");

  await tryCase(page, "All is well");
  await send(page).click();
  expect(await scan(), "signing").toEqual([]);
  await page.getByRole("button", { name: "Decline" }).click();

  await page.setViewportSize({ width: 390, height: 844 });
  expect(await scan(), "phone").toEqual([]);
});
