import "server-only";
import type { Nft } from "@/wallet/nft";
import { cleanLabel } from "@/wallet/token";

const MAX_TRAITS = 24;

/** Reads the list that nearly all makers of NFTs write in the same way. */
export function readTraits(metadata: unknown): Nft["traits"] {
  const attributes = (metadata as { attributes?: unknown } | null)?.attributes;
  if (!Array.isArray(attributes)) return [];
  return attributes
    .flatMap((trait: Record<string, unknown> | null) => {
      if (typeof trait?.trait_type !== "string" || !["string", "number", "boolean"].includes(typeof trait.value)) return [];
      const isDate = trait.display_type === "date" && typeof trait.value === "number";
      const day = isDate ? new Date((trait.value as number) * 1000) : null;
      const text = day && !Number.isNaN(day.getTime()) ? day.toISOString().slice(0, 10) : String(trait.value);
      const [name, value] = [cleanLabel(trait.trait_type, 30), cleanLabel(text, 60)];
      return name && value ? [{ name, value }] : [];
    })
    .slice(0, MAX_TRAITS);
}
