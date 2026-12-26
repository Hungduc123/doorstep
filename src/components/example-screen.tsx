"use client";

import Link from "next/link";
import { exampleWallet } from "@/state/open-wallet";
import { TwoSides } from "./two-sides";

/** A wallet to look around in. It does not load AppKit, and it cannot reach any network. */
export function ExampleScreen() {
  return (
    <TwoSides open={exampleWallet} base="/example">
      <Link href="/" className="button-outline">
        Connect wallet
      </Link>
    </TwoSides>
  );
}
