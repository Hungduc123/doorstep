import { test as base, expect } from "@playwright/test";
import { TEST_KEY } from "../support/fake-alchemy";
import { APP_URL } from "./world";

/**
 * Holds in every test, whatever it is about: the page logs no errors, talks to
 * no other site, and never receives the Alchemy key.
 */
export const test = base.extend<{ watch: void; allowErrors: RegExp | null }>({
  allowErrors: [null, { option: true }],
  watch: [
    async ({ page, allowErrors }, use) => {
      const errors: string[] = [];
      const elsewhere: string[] = [];
      const bodies: Promise<string>[] = [];

      page.on("pageerror", (error) => errors.push(error.message));
      page.on("console", (message) => {
        if (message.type() === "error" && !allowErrors?.test(message.text())) errors.push(message.text());
      });
      page.on("request", (request) => {
        if (/^https?:/.test(request.url()) && !request.url().startsWith(APP_URL)) elsewhere.push(request.url());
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
