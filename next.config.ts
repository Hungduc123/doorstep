import type { NextConfig } from "next";
import { LOGO_SOURCES } from "./src/wallet/logo";
import { PICTURE_SOURCES } from "./src/wallet/picture";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Without these two, `next dev` adds instructions for coding tools to the repository.
  agentRules: false,
  experimental: { agentUpgrade: false },
  // The server fetches and shrinks logos and pictures, so nobody else learns which tokens and NFTs you have.
  images: { remotePatterns: [...LOGO_SOURCES, ...PICTURE_SOURCES].map((source) => new URL(`${source}**`)) },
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
