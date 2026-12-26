import { formatUnits, parseUnits } from "viem";

export type AmountReading =
  | { ok: true; value: bigint }
  | { ok: false; problem: "empty" | "not-a-number" | "comma" | "zero" }
  | { ok: false; problem: "too-many-decimals"; decimals: number };

/**
 * Reads what a person typed. "1,250" means 1250 in some countries and 1.25 in
 * others, so a comma is never guessed at.
 */
export function readAmount(text: string, decimals: number): AmountReading {
  const typed = text.trim();
  if (!typed) return { ok: false, problem: "empty" };
  if (typed.includes(",")) return { ok: false, problem: "comma" };
  if (!/^(\d+\.?\d*|\.\d+)$/.test(typed)) return { ok: false, problem: "not-a-number" };

  const fraction = typed.split(".")[1]?.replace(/0+$/, "") ?? "";
  if (fraction.length > decimals) return { ok: false, problem: "too-many-decimals", decimals };

  const value = parseUnits(typed as `${number}`, decimals);
  return value === 0n ? { ok: false, problem: "zero" } : { ok: true, value };
}

/** Always rounds down, so the screen never shows more than there is. */
export function formatAmount(value: bigint, decimals: number, maxFractionDigits = 6): string {
  const exact = formatUnits(value, decimals);
  const smallest = 10 ** -maxFractionDigits;
  const isTooSmall = maxFractionDigits < decimals && value > 0n && Number(exact) < smallest;
  if (isTooSmall) return `<${smallest.toFixed(maxFractionDigits)}`;
  return new Intl.NumberFormat("en-US", {
    maximumFractionDigits: maxFractionDigits,
    roundingMode: "trunc",
  }).format(exact as Intl.StringNumericLiteral);
}

/** Every digit, for amounts that a person is about to agree to. */
export const exactAmount = (value: bigint, decimals: number) => formatAmount(value, decimals, decimals);

const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export function formatMoney(value: number): string {
  return value > 0 && value < 0.01 ? "<$0.01" : dollars.format(value);
}
