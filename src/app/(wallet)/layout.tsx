import type { ReactNode } from "react";
import { WalletProviders } from "@/state/wallet-providers";

export default function WalletLayout({ children }: { children: ReactNode }) {
  return <WalletProviders>{children}</WalletProviders>;
}
