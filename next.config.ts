import type { NextConfig } from "next";
import { LOGO_SOURCES } from "./src/wallet/logo";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Without these two, `next dev` adds instructions for coding tools to the repository.
  agentRules: false,
  experimental: { agentUpgrade: false },
  // The server fetches and shrinks the logos, so nobody else learns which tokens you have.
  images: { remotePatterns: LOGO_SOURCES.map((source) => new URL(`${source}**`)) },
  headers: async () => [
    {
      source: "/:path*",
      headers: [
        { key: "x-content-type-options", value: "nosniff" },
        { key: "referrer-policy", value: "no-referrer" },
        { key: "permissions-policy", value: "camera=(), microphone=(), geolocation=()" },
      ],
    },
  ],
};

export default nextConfig;
