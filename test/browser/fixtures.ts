import { type BrowserContext, test as base, expect } from "@playwright/test";
import { TEST_KEY } from "../support/fake-alchemy";
import { APP_URL } from "./world";

/** Stands in for Reown's servers, which AppKit asks for wallets and settings. */
async function standInForReown(context: BrowserContext) {
  const answers: Record<string, unknown> = {
    "/appkit/v1/config": { features: [] },
    "/appkit/v1/project-limits": { planLimits: { tier: "starter", isAboveMauLimit: false, isAboveRpcLimit: false } },
    "/getWallets": { count: 0, data: [] },
    "/getAnalyticsConfig": { isAnalyticsEnabled: false },
  };
  await context.route("https://api.web3modal.org/**", (route) =>
    route.fulfill({ json: answers[new URL(route.request().url()).pathname] ?? {} }),
  );
  await context.route("https://pulse.walletconnect.org/**", (route) => route.fulfill({ status: 202, body: "" }));
  await context.route("https://rpc.walletconnect.org/**", (route) => {
    const call = route.request().method() === "POST" ? (route.request().postDataJSON() as { id: number }) : null;
    return route.fulfill({ json: call ? { jsonrpc: "2.0", id: call.id, result: "0x0" } : {} });
  });
  await context.routeWebSocket(/^wss:\/\/relay\.walletconnect\.org/, () => {});
}

const REOWN = /^https:\/\/(api\.web3modal|rpc\.walletconnect|pulse\.walletconnect)\.org\//;

/**
 * Holds in every test, whatever it is about: the page logs no errors, talks to
 * no site but AppKit's, tells that one nothing but what AppKit itself needs, and
 * never receives the Alchemy key.
 */
export const test = base.extend<{ watch: void; allowErrors: RegExp | null }>({
  allowErrors: [null, { option: true }],
  watch: [
    async ({ page, context, allowErrors }, use) => {
      const errors: string[] = [];
      const elsewhere: string[] = [];
      const bodies: Promise<string>[] = [];
      await standInForReown(context);

      page.on("pageerror", (error) => errors.push(error.message));
      page.on("console", (message) => {
        if (message.type() === "error" && !allowErrors?.test(message.text())) errors.push(message.text());
      });
      page.on("request", (request) => {
        const url = request.url();
        if (/^https?:/.test(url) && !url.startsWith(APP_URL) && !REOWN.test(url)) elsewhere.push(url);
      });
      page.on("response", (response) => {
        bodies.push(response.text().catch(() => ""), Promise.resolve(JSON.stringify(response.headers())));
      });

      await use();

      expect(errors).toEqual([]);
      expect(elsewhere).toEqual([]);
      expect((await Promise.all(bodies)).filter((body) => body.includes(TEST_KEY))).toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
