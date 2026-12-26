import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "@fontsource-variable/phudu";
import "@fontsource-variable/familjen-grotesk";
import "@fontsource-variable/atkinson-hyperlegible-mono";
import "./globals.css";

export const metadata: Metadata = {
  title: "Doorstep, a wallet that checks before you sign",
  description:
    "See your tokens and send them. Every address has its own tiles, and every transfer is tried out before you sign it.",
};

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
