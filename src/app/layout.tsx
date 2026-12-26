import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "@fontsource-variable/phudu";
import "@fontsource-variable/familjen-grotesk";
import "@fontsource-variable/atkinson-hyperlegible-mono";
import { siteAddress } from "@/server/site";
import "./globals.css";

const title = "Doorstep, a wallet that checks before you sign";
const description =
  "See your tokens and send them. Every address has its own tiles, and every transfer is tried out before you sign it.";

/** The picture that chats show next to a link needs a whole address, and only the site itself knows its own. */
export function generateMetadata(): Metadata {
  return {
    metadataBase: siteAddress(null),
    title,
    description,
    openGraph: { type: "website", siteName: "Doorstep", title, description },
    twitter: { card: "summary_large_image" },
  };
}

export const viewport: Viewport = {
  themeColor: "#cfe0d7",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
