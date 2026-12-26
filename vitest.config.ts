import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@": here("./src"),
      // Next.js handles this import itself. Outside of Next.js it always throws.
      "server-only": here("./test/support/empty.ts"),
    },
  },
  test: {
    include: ["test/{unit,server,chain}/**/*.test.ts"],
    testTimeout: 20_000,
    hookTimeout: 30_000,
  },
});
