"use client";

import { useRouter } from "next/navigation";
import { type ReactNode, useEffect } from "react";
import { WagmiProvider } from "wagmi";
import { wagmiConfig } from "./appkit";
import { DataProvider } from "./data-provider";
import { onSessionChange } from "./session-change";

/** For the pages with a real wallet. The example does without, so that it does not load AppKit. */
export function WalletProviders({ children }: { children: ReactNode }) {
  return (
    <WagmiProvider config={wagmiConfig}>
      <DataProvider>{children}</DataProvider>
      <FollowSession />
    </WagmiProvider>
  );
}

/** The server decides who sees which page, so it is asked again when the session changes. */
function FollowSession() {
  const router = useRouter();
  useEffect(() => onSessionChange(() => router.refresh()), [router]);
  return null;
}
