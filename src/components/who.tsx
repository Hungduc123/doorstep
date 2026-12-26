import type { Address } from "viem";
import { shortAddress } from "@/wallet/address";

/** A name, or the address if there is none. The typeface for names only has capitals, which would change an address. */
export function Who({ name, address }: { name?: string | null; address: Address }) {
  return (
    <span translate="no" style={name ? undefined : { font: "400 1.0625rem / 1.5 var(--mono)" }}>
      {name ?? shortAddress(address)}
    </span>
  );
}
