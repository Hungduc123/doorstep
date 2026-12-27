import AxeBuilder from "@axe-core/playwright";
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";

const MAI = "0x9f91DA9b434813122606F5E8961296a80622dA61";
const NOT_MAI = "0x9f91C721a4400Ac4C0096d506E352580da33dA61";

const send = (page: Page) => page.getByRole("button", { name: /^Send \d/ });
const sendPanel = (page: Page) => page.locator("#theirs");
const tryCase = async (page: Page, name: string) => {
  await page.getByRole("combobox", { name: "Try" }).click();
  await page.getByRole("option", { name }).click();
};
const row = (page: Page, name: string) => page.getByRole("region", { name: "Tokens" }).getByRole("button", { name });
const usdcRow = (page: Page) => row(page, "USD Coin on Base").first();
const goTo = (page: Page, room: string) => page.getByRole("link", { name: room }).filter({ visible: true }).click();

test.beforeEach(({ page }) => page.goto("/example"));

test("shows a finished check without connecting anything", async ({ page }) => {
  const calls: string[] = [];
  page.on("request", (request) => /\/api\/|walletconnect|web3modal/.test(request.url()) && calls.push(request.url()));
  await page.reload();

  await expect(page.getByRole("heading", { name: "What will happen" })).toBeVisible();
  await expect(page.getByRole("row", { name: "You 1,250 1,000 USDC" })).toBeVisible();
  await expect(page.getByRole("row", { name: "Mai 75 325 USDC" })).toBeVisible();
  await expect(send(page)).toHaveText("Send 250 USDC to Mai");
  expect(calls).toEqual([]);
});

test("is complete before any script runs", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto("/example");
  await expect(page.getByRole("row", { name: "Mai 75 325 USDC" })).toBeVisible();
  await context.close();
});

test("delivers a transfer and updates the balances", async ({ page }) => {
  await send(page).click();
  await expect(page.getByRole("heading", { name: "Sending" })).toBeFocused();
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Delivered" })).toBeVisible();

  await expect(usdcRow(page)).toHaveAccessibleName(/You have 1,000 worth \$1,000\.00/);

  await goTo(page, "History");
  await expect(page.getByRole("button", { name: /^To Mai USDC on Base −250/ })).toBeVisible();
  await goTo(page, "Tokens");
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
  await page.getByRole("button", { name: "Send USDC", exact: true }).click();
  await expect(to).toBeFocused();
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
  await page.getByRole("combobox", { name: "Address book" }).click();
  await expect(page.getByRole("option").first()).toHaveText(/^Rent 0x5560/);
  await page.keyboard.press("Escape");
  await goTo(page, "People");
  await expect(page.getByRole("region", { name: "People" }).getByRole("button", { name: /0x/ })).toHaveCount(4);
});

test("turns the right side into whatever is picked on the left", async ({ page }) => {
  const token = page.getByRole("group", { name: "Token to send" });
  await expect(usdcRow(page)).toHaveAttribute("aria-current", "true");
  await row(page, "Chainlink on Ethereum").click();
  await expect(token).toContainText("Chainlink on Ethereum");
  await expect(row(page, "Chainlink on Ethereum")).toHaveAttribute("aria-current", "true");
  await expect(usdcRow(page)).not.toHaveAttribute("aria-current");
  await expect(page.getByLabel("Amount")).toBeFocused();
  await expect(page.getByLabel("Amount")).toHaveValue("");
  await expect(page.getByLabel("To", { exact: true })).toHaveValue(MAI);

  await goTo(page, "People");
  await page.getByRole("button", { name: /^Dad 0x/ }).click();
  await expect(token).toContainText("Chainlink on Ethereum");
  await expect(page.getByLabel("To", { exact: true })).toHaveValue(/^0xE2bA/);

  await goTo(page, "History");
  await page.getByRole("button", { name: /^From Exchange ARB/ }).click();
  await expect(page.getByRole("heading", { name: "Received" })).toBeVisible();
  await page.getByRole("button", { name: "Send to Exchange" }).click();
  await expect(page).toHaveURL(/\/example$/);
  await expect(page.getByLabel("To", { exact: true })).toHaveValue(/^0x73C9/);
  await expect(page.getByLabel("Amount")).toBeFocused();
});

test("places the cursor at once, so that fast typing never lands in the wrong field", async ({ page }) => {
  const focused = await row(page, "Chainlink on Ethereum").evaluate(async (button: HTMLElement) => {
    button.click();
    await Promise.resolve();
    return document.activeElement?.id;
  });
  expect(focused).toBe("amount");
});

test("shows every token with its own logo and its network", async ({ page }) => {
  const images = (name: string) => row(page, name).locator("img");
  await expect(images("USD Coin on Base")).toHaveCount(2);
  for (const image of await images("USD Coin on Base").all()) {
    expect(await image.evaluate((element: HTMLImageElement) => element.decode().then(() => element.naturalWidth))).toBeGreaterThan(0);
  }
  // This one only calls itself USDC. It gets the first letter and no logo.
  await page.getByText("2 without a price").click();
  const fake = row(page, "No price").filter({ hasText: "USDC" });
  await expect(fake).toContainText(/^U/);
  await expect(fake.locator("img")).toHaveCount(1);
});

test("hides tokens under a cent, and remembers to show them", async ({ page }) => {
  const small = row(page, "POL on Polygon");
  const show = page.getByRole("switch", { name: "Show 2 worth less than $0.01" });
  await expect(small).toBeHidden();
  await show.check();
  await expect(small).toBeVisible();
  await page.reload();
  await expect(small).toBeVisible();
  await show.uncheck();
  await expect(small).toBeHidden();
});

const pickNetwork = async (page: Page, name: string) => {
  await page.getByRole("combobox", { name: "Network" }).click();
  await page.getByRole("option", { name, exact: true }).click();
};

test("shows one network at a time, in every room", async ({ page }) => {
  // The colours are those of the account that works there.
  const colours = () => page.getByRole("banner").evaluate((header) => getComputedStyle(header).backgroundColor);
  const onEthereum = await colours();
  await pickNetwork(page, "Solana");
  expect(await colours()).not.toBe(onEthereum);
  const tokens = page.getByRole("region", { name: "Tokens" });
  await expect(tokens.locator("li button")).toHaveCount(1);
  await expect(tokens.getByText("$261.28").first()).toBeVisible();
  // The form goes along. The address of Mai does not work there, so it is gone.
  await expect(page.getByRole("group", { name: "Token to send" })).toContainText("Solana on Solana");
  await expect(page.getByLabel("To", { exact: true })).toHaveValue("");

  await goTo(page, "NFTs");
  await expect(wall(page).getByRole("button", { name: "Phoenix Kite from Kites of Huế on Solana" })).toBeVisible();
  await expect(wall(page).locator("li button:visible")).toHaveCount(1);
  await goTo(page, "History");
  const history = page.getByRole("region", { name: "History" });
  await expect(history.locator("li button")).toHaveCount(2);
  await expect(history.getByRole("button", { name: /^From Lan SOL on Solana \+1\.2/ })).toBeVisible();
  await pickNetwork(page, "Polygon");
  expect(await colours()).toBe(onEthereum);
  await goTo(page, "NFTs");
  await expect(wall(page).getByText("You have no NFTs on Polygon.")).toBeVisible();

  // Somebody who picks a person on Solana gets a token that can go there.
  await goTo(page, "People");
  await page.getByRole("button", { name: /^Lan / }).click();
  await expect(page.getByRole("group", { name: "Token to send" })).toContainText("Solana on Solana");
  await goTo(page, "Tokens");
  await expect(page.getByRole("combobox", { name: "Network" })).toHaveAccessibleName("Network All networks");
});

test("sends SOL, which can come too late", async ({ page }) => {
  await row(page, "Solana on Solana").click();
  const book = page.getByRole("combobox", { name: "Address book" });
  await book.click();
  // Only somebody with an address on Solana can get it.
  await expect(page.getByRole("option")).toHaveText([/^Lan /]);
  await page.getByRole("option").click();
  await page.getByLabel("Amount").fill("0.5");
  await page.getByRole("button", { name: "Send 0.5 SOL to Lan" }).click();
  await expect(page.getByRole("button", { name: "Approve, then speed it up" })).toHaveCount(0);
  await page.getByRole("button", { name: "Approve, but too late" }).click();
  await expect(page.getByRole("heading", { name: "Too late" })).toBeVisible();
  await expect(sendPanel(page).getByText("Nothing moved")).toBeVisible();
  await expect(row(page, "Solana on Solana")).toHaveAccessibleName(/You have 1\.84/);
});

test("lets somebody choose which networks to see", async ({ page }) => {
  await page.getByRole("combobox", { name: "Network" }).click();
  await page.getByRole("option", { name: "Show or hide networks" }).click();
  const settings = page.getByRole("dialog", { name: "Settings" });
  await expect(settings.getByRole("switch", { checked: true })).toHaveCount(7);
  await settings.getByRole("switch", { name: "Base", exact: true }).uncheck();
  await settings.getByRole("switch", { name: "Base Sepolia" }).check();
  await page.keyboard.press("Escape");
  await expect(settings).toBeHidden();
  await expect(row(page, "USD Coin on Base")).toHaveCount(0);
  await expect(row(page, "Ether on Base Sepolia")).toBeVisible();

  // With everything off there is still a way back.
  await page.getByRole("button", { name: "Settings" }).click();
  await settings.getByRole("switch", { name: "All", exact: true }).check();
  for (const name of ["Ethereum", "Arbitrum One", "OP Mainnet", "Polygon", "Robinhood Chain", "Solana"]) {
    await settings.getByRole("switch", { name, exact: true }).uncheck();
  }
  await settings.getByRole("switch", { name: "All", exact: true }).uncheck();
  await settings.getByRole("button", { name: "Close" }).click();
  await expect(page.getByText("Every network is switched off.")).toBeVisible();
  await page.getByRole("button", { name: "Choose networks" }).click();
  await settings.getByRole("switch", { name: "Ethereum", exact: true }).check();
  await page.keyboard.press("Escape");
  await expect(row(page, "Ether on Ethereum")).toBeVisible();
});

const wall = (page: Page) => page.getByRole("region", { name: "NFTs" });

test("hangs every NFT on the wall, and shows the picked one next to it", async ({ page }) => {
  await goTo(page, "NFTs");
  await expect(wall(page).getByText("9 NFTs")).toBeVisible();
  await expect(wall(page).locator("li button:visible")).toHaveCount(9);
  for (const image of await wall(page).locator("li button img:visible").all()) {
    expect(await image.evaluate((element: HTMLImageElement) => element.decode().then(() => element.naturalWidth))).toBeGreaterThan(0);
  }

  const star = wall(page).getByRole("button", { name: "Mid-Autumn Star from Lanterns of Hội An on Base" });
  await star.click();
  await expect(star).toHaveAttribute("aria-current", "true");
  await expect(page.getByRole("heading", { name: "Mid-Autumn Star" })).toBeVisible();
  await expect(sendPanel(page).getByText("Cellophane")).toBeVisible();
  await expect(sendPanel(page).getByRole("listitem")).toHaveText(/^From\s+Dad\d+ \w+ \d{4}$/);

  // The floor belongs to the collection, so another one from it stands on the same tiles.
  const tiles = () => sendPanel(page).evaluate((side) => getComputedStyle(side).getPropertyValue("--tile-image"));
  const lanterns = await tiles();
  await wall(page).getByRole("button", { name: /^Tall Lantern/ }).click();
  expect(await tiles()).toBe(lanterns);
  await wall(page).getByRole("button", { name: /^Mực/ }).click();
  expect(await tiles()).not.toBe(lanterns);

  await page.getByRole("combobox", { name: "Collection" }).click();
  await page.getByRole("option", { name: "Alley Cats" }).click();
  await expect(wall(page).locator("li button:visible")).toHaveCount(3);
});

test("keeps NFTs that nobody asked for apart, and does not send them", async ({ page }) => {
  await goTo(page, "NFTs");
  const prize = wall(page).getByRole("button", { name: /^Claim at/ });
  await expect(prize).toBeHidden();
  await wall(page).getByText("1 that nobody asked for").click();
  await prize.click();
  await expect(sendPanel(page).getByText("Nobody asked for this one")).toBeVisible();
  await expect(sendPanel(page).getByText("connect your wallet")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Send", exact: true })).toHaveCount(0);
});

test("sends an NFT, which then leaves the wall", async ({ page }) => {
  await goTo(page, "NFTs");
  await wall(page).getByRole("button", { name: /^Diamond Lantern/ }).click();
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByRole("group", { name: "NFT to send" })).toContainText("Diamond Lantern");
  await expect(page.getByRole("row", { name: "You 1 0" })).toBeVisible();
  await expect(page.getByRole("row", { name: "Mai 0 1" })).toBeVisible();

  // Cancelling shows it again, and what was in the form for a token is still there.
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("heading", { name: "Diamond Lantern" })).toBeVisible();
  await page.getByRole("button", { name: "Send", exact: true }).click();

  await page.getByRole("combobox", { name: "Address book" }).click();
  await page.getByRole("option", { name: /^Dad/ }).click();
  await page.getByRole("button", { name: "Send Diamond Lantern to Dad" }).click();
  await expect(page.getByRole("heading", { name: "Sending" })).toBeFocused();
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Delivered" })).toBeVisible();
  await expect(wall(page).getByText("8 NFTs")).toBeVisible();
  await expect(wall(page).getByRole("button", { name: /^Diamond Lantern/ })).toHaveCount(0);

  await goTo(page, "History");
  await page.getByRole("button", { name: /^To Dad Diamond Lantern on Base −1/ }).click();
  await expect(sendPanel(page).getByText("Lanterns of Hội An")).toBeVisible();
  await goTo(page, "Tokens");
  await expect(send(page)).toHaveText("Send 250 USDC to Dad");
});

test("asks how many when there is more than one of an NFT", async ({ page }) => {
  await goTo(page, "NFTs");
  await wall(page).getByRole("button", { name: /^Cà phê sữa đá/ }).click();
  await page.getByRole("button", { name: "Send", exact: true }).click();
  const count = page.getByLabel("How many");
  await expect(count).toBeFocused();
  await count.fill("1.5");
  await page.getByLabel("To", { exact: true }).focus();
  await expect(page.getByText("Enter a whole number, like 1.")).toBeVisible();
  await count.fill("4");
  await expect(page.getByText("You have 3 of these.")).toBeVisible();
  await page.getByRole("button", { name: "All of them" }).click();
  await expect(count).toHaveValue("3");
  await count.fill("2");
  await page.getByRole("button", { name: "Send 2 × Cà phê sữa đá to Mai" }).click();
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Delivered" })).toBeVisible();
  await page.getByRole("button", { name: "Send something else" }).click();
  // The one that is left is still on the wall, and now knows where the others went.
  await expect(page.getByRole("heading", { name: "Cà phê sữa đá" })).toBeVisible();
  await expect(sendPanel(page).getByRole("listitem")).toHaveCount(2);
});

test("goes on with the NFT when the person is picked in another room", async ({ page }) => {
  await goTo(page, "NFTs");
  await wall(page).getByRole("button", { name: /^Cam/ }).click();
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await goTo(page, "People");
  await page.getByRole("button", { name: /^Dad 0x/ }).click();
  await expect(page.getByRole("button", { name: "Send Cam to Dad" })).toBeVisible();
  await expect(page.getByLabel("To", { exact: true })).toBeFocused();
});

test("shows only NFTs in the history, with the arrow keys", async ({ page }) => {
  await page.goto("/example/history");
  const list = page.getByRole("region", { name: "History" });
  await expect(list.getByRole("button", { name: /^To Mai USDC/ })).toBeVisible();
  await list.getByRole("radio", { name: "All" }).focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(list.getByRole("radio", { name: "NFTs" })).toBeChecked();
  await expect(list.getByRole("button", { name: /^To Mai USDC/ })).toHaveCount(0);
  await expect(list.locator("li button:visible")).toHaveCount(11);
  await list.getByRole("button", { name: /^To Dad Garlic Lantern on Base −1/ }).click();
  await expect(sendPanel(page).locator("img").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Send to Dad" })).toBeVisible();
});

test("keeps a transfer from an imitator apart", async ({ page }) => {
  await goTo(page, "History");
  const list = page.getByRole("region", { name: "History" });
  await expect(list.getByRole("button", { name: /^To Mai/ })).toBeVisible();
  await expect(list.getByText("+0.01")).toBeHidden();
  await list.getByText("1 from an address that imitates somebody").click();
  await list.getByRole("button", { name: /\+0\.01/ }).click();
  await expect(page.getByText("This is not Mai’s address")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Send to/ })).toBeHidden();
});

test("filters the history by network, with the keyboard", async ({ page }) => {
  await page.goto("/example/history");
  const network = page.getByRole("combobox", { name: "Network" });
  const rows = page.getByRole("region", { name: "History" }).locator("li button");
  await network.focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.type("arb");
  await page.keyboard.press("Enter");
  await expect(network).toHaveAccessibleName("Network Arbitrum One");
  await expect(rows).toHaveCount(1);
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Home");
  await page.keyboard.press("Escape");
  await expect(network).toHaveAccessibleName("Network Arbitrum One");
});

test("copes with hundreds of saved people", async ({ page }) => {
  await goTo(page, "People");
  const people = page.getByRole("region", { name: "People" });
  for (const [name, digit] of [["Mẹ", "1"], ["Đức", "2"], ["Mẫn", "3"]]) {
    await people.getByRole("button", { name: "Add" }).click();
    await people.getByLabel("Name").fill(name);
    await people.getByLabel("Address").fill(`0x${digit.repeat(40)}`);
    await people.getByRole("button", { name: "Save" }).click();
  }
  const book = page.getByRole("combobox", { name: "Address book" });
  await book.click();
  await expect(page.getByRole("option")).toHaveCount(6);
  // Typing jumps to a name here too, and does not need its accents.
  await page.keyboard.type("me");
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("To", { exact: true })).toHaveValue(`0x${"1".repeat(40)}`);
  await expect(page.getByLabel("Amount")).toBeFocused();

  // Without the accents, and from the form itself.
  const to = page.getByLabel("To", { exact: true });
  await to.fill("duc");
  await expect(page.getByRole("option")).toHaveCount(1);
  await page.keyboard.press("Enter");
  await expect(to).toHaveValue(`0x${"2".repeat(40)}`);

  await people.getByRole("searchbox").fill("me");
  await people.getByRole("button", { name: "Change Mẹ" }).click();
  await people.getByLabel("Name").fill("mai");
  await people.getByRole("button", { name: "Save" }).click();
  await expect(people.getByText("Somebody else has this name already.")).toBeVisible();
  await people.getByRole("button", { name: "Remove Mẹ" }).click();
  await expect(people.getByText("Nobody is called “me”.")).toBeVisible();
});

test("lays other tiles for every address", async ({ page }) => {
  const tiles = () => sendPanel(page).evaluate((side) => getComputedStyle(side).getPropertyValue("--tile-image"));
  const before = await tiles();
  await page.getByLabel("To", { exact: true }).fill(NOT_MAI);
  expect(await tiles()).not.toBe(before);
  await page.getByLabel("To", { exact: true }).fill(MAI);
  expect(await tiles()).toBe(before);
});

test("keeps the header and the right side in place next to a long list", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 600 });
  // Stands in for a wallet with a few hundred tokens.
  await page.addStyleTag({ content: "section[aria-label=Tokens] > ul { margin-top: 2000px }" });
  const action = page.locator("#action");
  await action.evaluate((side) => side.scrollTo({ top: side.scrollHeight }));
  expect(await action.evaluate((side) => side.scrollTop)).toBeGreaterThan(0);

  await row(page, "Arbitrum on Arbitrum One").click();
  expect(await page.evaluate(() => scrollY)).toBeGreaterThan(1000);
  await expect(page.getByLabel("Amount")).toBeFocused();
  await expect(page.getByRole("banner")).toBeInViewport({ ratio: 1 });
  await expect(sendPanel(page).getByText("Mai", { exact: true }).first()).toBeInViewport();
  await expect(page.getByRole("group", { name: "Token to send" })).toBeInViewport({ ratio: 1 });
  await expect(page.getByLabel("Amount")).toBeInViewport({ ratio: 1 });

  // A phone shows the form instead of the list, between the header and the navigation.
  await page.setViewportSize({ width: 390, height: 740 });
  await page.getByRole("button", { name: "Tokens" }).click();
  await row(page, "Chainlink on Ethereum").click();
  await expect(page.getByLabel("Amount")).toBeFocused();
  const box = async (part: Locator) => (await part.boundingBox())!;
  const header = await box(page.getByRole("banner"));
  const navigation = await box(page.getByRole("navigation").filter({ visible: true }));
  const title = await box(page.getByRole("heading", { name: "Send", exact: true }));
  const amount = await box(page.getByLabel("Amount"));
  expect(header.y).toBe(0);
  expect(title.y).toBeGreaterThanOrEqual(header.y + header.height);
  expect(amount.y + amount.height).toBeLessThanOrEqual(navigation.y);
});

test("works on a phone, one side at a time", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  const tokens = page.getByRole("region", { name: "Tokens" });
  await expect(tokens).toBeVisible();
  await expect(sendPanel(page)).toBeHidden();

  await row(page, "Chainlink on Ethereum").click();
  await expect(page.getByLabel("Amount")).toBeFocused();
  await expect(tokens).toBeHidden();
  await page.getByRole("button", { name: "Tokens" }).click();
  await expect(sendPanel(page)).toBeHidden();

  const fits = async (what: string) => {
    const [content, screen] = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
    expect(content, what).toBeLessThanOrEqual(screen);
  };
  for (const width of [360, 320]) {
    await page.setViewportSize({ width, height: 740 });
    for (const room of ["NFTs", "People", "History", "Tokens"]) {
      await goTo(page, room);
      await fits(room);
      await page.getByRole("region", { name: room }).locator("li button").first().click();
      await expect(sendPanel(page)).toBeVisible();
      await fits(`${room}, right side`);
    }
  }
  await goTo(page, "NFTs");
  await wall(page).getByRole("button", { name: /^Cam/ }).click();
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await fits("sending an NFT");
  await page.getByRole("combobox", { name: "Address book" }).click();
  await fits("the address book");
  await page.keyboard.press("Escape");
  await goTo(page, "Tokens");
  await row(page, "USD Coin on Base").first().click();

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
  await page.getByRole("combobox", { name: "Try" }).click();
  expect(await scan(), "dropdown").toEqual([]);
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "Settings" }).click();
  expect(await scan(), "settings").toEqual([]);
  await page.getByRole("button", { name: "Close" }).click();
  await page.getByRole("combobox", { name: "Network" }).click();
  expect(await scan(), "networks").toEqual([]);
  await page.keyboard.press("Escape");

  await tryCase(page, "All is well");
  await send(page).click();
  expect(await scan(), "signing").toEqual([]);
  await page.getByRole("button", { name: "Decline" }).click();

  await goTo(page, "NFTs");
  expect(await scan(), "NFTs").toEqual([]);
  await page.getByRole("button", { name: "Send", exact: true }).click();
  expect(await scan(), "sending an NFT").toEqual([]);
  await page.getByRole("combobox", { name: "Address book" }).click();
  expect(await scan(), "address book").toEqual([]);
  await page.keyboard.press("Escape");
  await wall(page).getByText("1 that nobody asked for").click();
  await wall(page).getByRole("button", { name: /^Claim at/ }).click();
  expect(await scan(), "spam").toEqual([]);

  await goTo(page, "People");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  expect(await scan(), "people").toEqual([]);
  await goTo(page, "History");
  expect(await scan(), "history").toEqual([]);

  await page.setViewportSize({ width: 390, height: 844 });
  expect(await scan(), "phone").toEqual([]);
  await page.goto("/");
  expect(await scan(), "login").toEqual([]);
});
