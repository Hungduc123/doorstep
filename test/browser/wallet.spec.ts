import type { Page } from "@playwright/test";
import { type Address, encodeFunctionData, erc721Abi, parseEther, parseGwei } from "viem";
import { mainnet } from "viem/chains";
import { expect, test } from "./fixtures";
import { appKit, connect, giveLantern, newPerson, onToken, ownerOf, signIn, stranger, usd, usdcOf } from "./person";
import { chain, TestWallet } from "./test-wallet";
import { LANTERNS } from "./world";

async function fill(page: Page, { amount, to, token = "USDC" }: { amount: string; to: Address; token?: "USDC" | "ETH" }) {
  await row(page, `${token === "ETH" ? "Ether" : token} on Base Sepolia`).click();
  await page.getByLabel("To", { exact: true }).fill(to);
  await page.getByLabel("Amount").fill(amount);
}

const send = (page: Page) => page.getByRole("button", { name: /^Send \d/ });
const heading = (page: Page, name: string) => page.getByRole("heading", { name, exact: true });
const row = (page: Page, name: string) => page.getByRole("region", { name: "Tokens" }).getByRole("button", { name });
const usdcRow = (page: Page) => row(page, "USDC on Base Sepolia");

/** Waits for the result of the check, like a person would, and then sends. */
async function pressSend(page: Page) {
  await expect(page.getByRole("row", { name: /^Network fee/ })).toBeVisible();
  await send(page).click();
}

test("sends a token for real", async ({ page }) => {
  const [me, friend] = [await newPerson(), await newPerson()];
  const wallet = await TestWallet.install(page, me);
  await signIn(page);

  await expect(usdcRow(page)).toHaveAccessibleName(/You have 1,000$/);
  await expect(page.getByRole("region", { name: "Tokens" }).getByText("$1,500.00").first()).toBeVisible();

  await fill(page, { amount: "250", to: friend.address });
  await page.getByLabel("Save it as").fill("Friend");
  await expect(page.getByRole("row", { name: /^You 1,000 750 USDC/ })).toBeVisible();
  await expect(page.getByRole("row", { name: /1,000 1,250 USDC$/ })).toBeVisible();
  await pressSend(page);
  await expect(heading(page, "Delivered")).toBeVisible({ timeout: 15_000 });

  expect(await usdcOf(me.address)).toBe(usd("750"));
  expect(await usdcOf(friend.address)).toBe(usd("1250"));
  expect(wallet.sent()).toHaveLength(1);
  await expect(page.getByRole("link", { name: "Show on Basescan" }).first()).toHaveAttribute(
    "href",
    /^https:\/\/sepolia\.basescan\.org\/tx\/0x[0-9a-f]{64}$/,
  );
  await expect(usdcRow(page)).toHaveAccessibleName(/You have 750$/);

  await page.getByRole("link", { name: "History" }).first().click();
  const history = page.getByRole("region", { name: "History" });
  await expect(history.getByRole("button", { name: /^To Friend USDC on Base Sepolia −250/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Send to Friend" })).toBeVisible();
  // New tokens come from an address that nobody owns, so there is nobody to send to.
  await history.getByRole("button", { name: /^From 0x0000…0000 USDC on Base Sepolia \+1,000/ }).click();
  await expect(page.getByRole("heading", { name: "Received" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Send to/ })).toHaveCount(0);
});

test.describe("NFTs", () => {
  const wall = (page: Page) => page.getByRole("region", { name: "NFTs" });
  /** Alchemy's pictures are on the internet, and the tests are not. */
  const standInForPictures = (page: Page) =>
    page.route(/\/_next\/image\?url=https/, (route) =>
      route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"/>' }),
    );

  test("sends one for real", async ({ page }) => {
    await standInForPictures(page);
    const [me, friend] = [await newPerson(), await newPerson()];
    const id = await giveLantern(me.address);
    const wallet = await TestWallet.install(page, me);
    await signIn(page);
    await page.getByRole("link", { name: "NFTs" }).first().click();
    await wall(page).getByRole("button", { name: `Lantern ${id} from Lanterns on Base Sepolia` }).click();
    await expect(heading(page, `Lantern ${id}`)).toBeVisible();
    await expect(page.locator("#theirs").getByText("Minted")).toBeVisible();

    await page.getByRole("button", { name: "Send", exact: true }).click();
    await expect(page.getByLabel("To", { exact: true })).toBeFocused();
    await expect(page.getByLabel("How many")).toHaveCount(0);
    await page.getByLabel("To", { exact: true }).fill(friend.address);
    await page.getByLabel("Save it as").fill("Friend");
    await expect(page.getByRole("row", { name: "You 1 0" })).toBeVisible();
    await expect(page.getByRole("row", { name: /^Network fee/ })).toBeVisible();
    await page.getByRole("button", { name: `Send Lantern ${id}` }).click();
    await expect(heading(page, "Delivered")).toBeVisible({ timeout: 15_000 });

    expect(await ownerOf(id)).toBe(friend.address);
    expect(wallet.sent()).toHaveLength(1);
    // It leaves the wall by itself.
    await expect(wall(page).getByRole("button", { name: `Lantern ${id}` })).toHaveCount(0, { timeout: 15_000 });
    await page.getByRole("link", { name: "History" }).first().click();
    await expect(page.getByRole("button", { name: `To Friend Lantern ${id} on Base Sepolia −1` })).toBeVisible();
  });

  test("does not open the wallet for one that has left in the meantime", async ({ page }) => {
    await standInForPictures(page);
    const [me, friend] = [await newPerson(), await newPerson()];
    const id = await giveLantern(me.address);
    const wallet = await TestWallet.install(page, me);
    await signIn(page);
    await page.getByRole("link", { name: "NFTs" }).first().click();
    await wall(page).getByRole("button", { name: `Lantern ${id}` }).click();
    await page.getByRole("button", { name: "Send", exact: true }).click();
    await page.getByLabel("To", { exact: true }).fill(friend.address);
    await expect(page.getByRole("row", { name: /^Network fee/ })).toBeVisible();

    const data = encodeFunctionData({ abi: erc721Abi, functionName: "safeTransferFrom", args: [me.address, stranger().address, id] });
    await chain.waitForTransactionReceipt({ hash: await chain.sendTransaction({ account: me.address, to: LANTERNS, data }) });
    await page.getByRole("button", { name: `Send Lantern ${id}` }).click();
    await expect(page.getByText("You do not have this NFT any more.")).toBeVisible();
    await expect(page.getByRole("button", { name: "This cannot be sent" })).toBeVisible();
    expect(wallet.sent()).toEqual([]);
  });

  test("come page by page, with pictures that only this site asks for", async ({ page }) => {
    await standInForPictures(page);
    await TestWallet.install(page, await newPerson());
    await signIn(page);
    await page.getByRole("link", { name: "NFTs" }).first().click();
    const lantern = wall(page).getByRole("button", { name: "Round Lantern from Lanterns on Ethereum" });
    await expect(lantern.locator("img").first()).toHaveAttribute("src", /^(http:\/\/localhost:\d+)?\/_next\/image\?url=https%3A%2F%2Fnft2-cdn\.alchemy\.com/);
    await expect(wall(page).getByText("1+ NFTs")).toBeVisible();
    await page.getByRole("button", { name: "Show more NFTs" }).click();
    await expect(wall(page).getByText("1 NFT", { exact: true })).toBeVisible();
    await expect(wall(page).getByText("1 that nobody asked for")).toBeVisible();
    await expect(page.getByRole("link", { name: "Show on Etherscan" })).toHaveAttribute("href", /etherscan\.io\/nft\/0x793D72c6A720F2539e26460642dD7AC93dF2670C\/3$/);

    // Real ones stay where they are, unless the site allows it.
    await page.getByRole("button", { name: "Send", exact: true }).click();
    await expect(page.getByText("Sending on Ethereum is switched off here")).toBeVisible();
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(heading(page, "Round Lantern")).toBeVisible();
  });

  test.describe("without its picture", () => {
    test.use({ allowErrors: /status of 404/ });

    test("shows its name instead", async ({ page }) => {
      await page.route(/\/_next\/image\?url=https/, (route) => route.fulfill({ status: 404 }));
      await TestWallet.install(page, await newPerson());
      await signIn(page);
      await page.getByRole("link", { name: "NFTs" }).first().click();
      const lantern = wall(page).getByRole("button", { name: "Round Lantern" });
      await expect(lantern.locator("[data-size=small]")).toHaveText("Round Lantern");
    });
  });
});

test("sends all ETH and still pays the fee", async ({ page }) => {
  const [me, friend] = [await newPerson(), await newPerson()];
  await TestWallet.install(page, me);
  await signIn(page);
  await fill(page, { amount: "1", to: friend.address, token: "ETH" });
  await page.getByRole("button", { name: "Use all" }).click();
  await expect(page.getByLabel("Amount")).toHaveValue(/^4\.99/);
  await pressSend(page);
  await expect(heading(page, "Delivered")).toBeVisible({ timeout: 15_000 });
  expect(await chain.getBalance({ address: friend.address })).toBeGreaterThan(parseEther("9.99"));
});

test("sends nothing when the person declines", async ({ page }) => {
  const [me, friend] = [await newPerson(), await newPerson()];
  const wallet = await TestWallet.install(page, me);
  wallet.answer = "decline";
  await signIn(page);
  await fill(page, { amount: "10", to: friend.address });
  await pressSend(page);
  await expect(page.getByText("You declined in your wallet")).toBeVisible();
  expect(await usdcOf(me.address)).toBe(usd("1000"));
});

test("asks the wallet to switch networks first", async ({ page }) => {
  const [me, friend] = [await newPerson(), await newPerson()];
  const wallet = await TestWallet.install(page, me, mainnet.id);
  await signIn(page);
  wallet.chainId = mainnet.id;
  await fill(page, { amount: "10", to: friend.address });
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
  await signIn(page);
  await fill(page, { amount: "900", to: friend.address });
  await expect(send(page)).toBeVisible();
  await expect(page.getByRole("row", { name: /^Network fee/ })).toBeVisible();

  await onToken("burn", [me.address, usd("500")]);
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
    await signIn(page);
    await fill(page, { amount: "10", to: friend.address });
    await pressSend(page);
    await expect(page.getByText("On its way on Base Sepolia")).toBeVisible();

    await page.goto("/wallet/history");
    const sent = page.getByRole("region", { name: "History" }).getByRole("button", { name: /^To/ });
    await expect(sent).toContainText("On its way");
    await chain.mine({ blocks: 1 });
    await expect(sent).not.toContainText("On its way", { timeout: 15_000 });
    await expect(sent).toContainText("−10");
    await page.getByRole("link", { name: "Tokens" }).first().click();
    await expect(usdcRow(page)).toHaveAccessibleName(/You have 990$/, { timeout: 15_000 });
  });

  test("follows a transfer that is sped up in the wallet", async ({ page }) => {
    await chain.setAutomine(true);
    const [me, friend] = [await newPerson(), await newPerson()];
    await chain.setAutomine(false);
    await TestWallet.install(page, me);
    await signIn(page);
    await fill(page, { amount: "10", to: friend.address });
    await pressSend(page);
    const link = page.getByRole("link", { name: "Show on Basescan" }).first();
    const before = (await link.getAttribute("href"))!;
    const hash = before.split("/").pop() as `0x${string}`;
    await page.waitForTimeout(1_500);

    const { nonce, to, input } = await chain.getTransaction({ hash });
    const faster = await chain.sendTransaction({
      account: me.address,
      to,
      data: input,
      nonce,
      maxFeePerGas: parseGwei("90"),
      maxPriorityFeePerGas: parseGwei("80"),
    });
    await chain.mine({ blocks: 1 });
    await expect(heading(page, "Delivered")).toBeVisible({ timeout: 15_000 });
    await expect(link).toHaveAttribute("href", new RegExp(`${faster}$`));
    expect(await usdcOf(friend.address)).toBe(usd("1010"));
  });
});

test("shows a real token, but does not send it unless the site allows that", async ({ page }) => {
  await TestWallet.install(page, await newPerson());
  await signIn(page);
  await row(page, "Ether on Ethereum").click();
  await expect(page.getByRole("group", { name: "Token to send" })).toContainText("Ether on Ethereum");
  await expect(page.getByText("Sending on Ethereum is switched off here")).toBeVisible();
  await expect(page.getByLabel("Amount")).toBeHidden();

  await page.getByRole("button", { name: "Send ETH on Base Sepolia instead" }).click();
  await expect(page.getByLabel("Amount")).toBeVisible();
});

test("starts with the main networks, and remembers which ones somebody wants to see", async ({ page }) => {
  await TestWallet.install(page, await newPerson());
  await connect(page);
  await appKit(page).getByRole("button", { name: "Sign", exact: true }).click();
  await expect(row(page, "Ether on Ethereum")).toBeVisible();
  await expect(usdcRow(page)).toHaveCount(0);

  // Nothing can be sent from here yet, so this is the way to something that can.
  await page.getByRole("button", { name: "Show the test networks" }).click();
  await expect(usdcRow(page)).toBeVisible();

  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByRole("switch", { name: "All", exact: true })).toBeChecked();
  await page.getByRole("switch", { name: "Ethereum", exact: true }).uncheck();
  await page.keyboard.press("Escape");
  await expect(row(page, "Ether on Ethereum")).toHaveCount(0);

  const network = page.getByRole("combobox", { name: "Network" });
  await network.click();
  await expect(page.getByRole("option", { name: "Ethereum", exact: true })).toHaveCount(0);
  await page.getByRole("option", { name: "Base Sepolia" }).click();
  await expect(network).toHaveAccessibleName("Network Base Sepolia");

  const asked: string[] = [];
  page.on("request", (request) => request.url().includes("/api/tokens") && asked.push(new URL(request.url()).searchParams.get("networks")!));
  await page.reload();
  await expect(usdcRow(page)).toBeVisible();
  await expect(network).toHaveAccessibleName("Network Base Sepolia");
  // The one that is hidden is not even asked about.
  expect(asked[0].split(",")).toContain("84532");
  expect(asked[0].split(",")).not.toContain("1");
});

test("points to test money when there is none", async ({ page }) => {
  await TestWallet.install(page, stranger());
  await signIn(page);
  await expect(page.getByRole("link", { name: "Alchemy faucets" })).toBeVisible();
});

test("asks for a new signature when the person changes accounts", async ({ page }) => {
  const [me, other, friend] = [await newPerson(), await newPerson(), await newPerson()];
  const wallet = await TestWallet.install(page, me);
  await signIn(page);
  await fill(page, { amount: "250", to: friend.address });
  await wallet.use(other);
  await appKit(page).getByRole("button", { name: "Sign", exact: true }).click();
  await expect(page.getByText(`${other.address.slice(0, 6)}…${other.address.slice(-4)}`).first()).toBeVisible();
  await expect(page.getByLabel("Amount")).toHaveValue("");
  await expect(page.getByLabel("To", { exact: true })).toHaveValue("");
});

test("shows the wallet without the wallet, but does not send", async ({ page }) => {
  const [me, friend] = [await newPerson(), await newPerson()];
  const wallet = await TestWallet.install(page, me);
  await signIn(page);
  wallet.lock();
  await page.reload();
  await expect(page.getByRole("button", { name: "Reconnect wallet" })).toBeVisible({ timeout: 15_000 });
  await fill(page, { amount: "10", to: friend.address });
  await page.getByRole("button", { name: "Open your wallet to send this" }).click();
  expect(wallet.sent()).toEqual([]);

  await appKit(page).getByText("Test Wallet").click();
  await expect(page.getByRole("button", { name: /^Account/ })).toBeVisible();
  await pressSend(page);
  await expect(heading(page, "Delivered")).toBeVisible({ timeout: 15_000 });
  expect(wallet.requests.filter(({ method }) => method === "personal_sign")).toHaveLength(1);
});

test.describe("when Alchemy does not answer", () => {
  // The browser logs every failed request as an error. Here that is the point.
  test.use({ allowErrors: /status of 50\d/ });

  test("says what to do about a missing key", async ({ page }) => {
    await TestWallet.install(page, await newPerson());
    await page.route("**/api/tokens*", (route) => route.fulfill({ status: 503, json: { problem: "missing-key" } }));
    await signIn(page);
    await expect(page.getByText("This site has no Alchemy key yet")).toBeVisible();
    await expect(page.getByText("You can send as soon as your tokens have loaded.")).toBeVisible();
  });

  test("lets the person try again", async ({ page }) => {
    await TestWallet.install(page, await newPerson());
    let down = true;
    await page.route("**/api/tokens*", (route) => (down ? route.fulfill({ status: 502, json: { problem: "unreachable" } }) : route.continue()));
    await signIn(page);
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
    const wallet = await TestWallet.install(page, me);
    await signIn(page);
    await page.route("**/api/rpc/**", (route) => route.abort());
    await fill(page, { amount: "10", to: friend.address });
    await expect(page.getByText("This transfer could not be checked")).toBeVisible({ timeout: 20_000 });
    await send(page).click();
    await expect(heading(page, "Sending")).toBeHidden();
    expect(wallet.sent()).toEqual([]);
  });
});
