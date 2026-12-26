import { describe, expect, it } from "vitest";
import { exactAmount, formatAmount, formatMoney, readAmount, shortAmount } from "@/wallet/amount";

describe("readAmount", () => {
  it.each([
    ["250", 6, 250_000_000n],
    [" 0.5 ", 18, 500_000_000_000_000_000n],
    [".5", 6, 500_000n],
    ["5.", 6, 5_000_000n],
    ["1.250000000", 6, 1_250_000n],
  ])("reads %j with %i decimals", (text, decimals, value) => {
    expect(readAmount(text, decimals)).toEqual({ ok: true, value });
  });

  it.each([
    ["", "empty"],
    ["1,250", "comma"],
    ["1.2.3", "not-a-number"],
    ["1e3", "not-a-number"],
    ["-1", "not-a-number"],
    ["0.000", "zero"],
    ["0.1234567", "too-many-decimals"],
  ])("does not accept %j", (text, problem) => {
    expect(readAmount(text, 6)).toMatchObject({ ok: false, problem });
  });
});

describe("formatAmount", () => {
  it("never rounds up", () => {
    expect(formatAmount(1_999_999_999n, 9)).toBe("1.999999");
    expect(formatAmount(999_999_999_999_999_999n, 18)).toBe("0.999999");
  });

  it("keeps every digit of numbers that are too large for a normal number", () => {
    expect(formatAmount(123_456_789_012_345_678_901_234_567n, 6)).toBe("123,456,789,012,345,678,901.234567");
  });

  it("does not show a tiny balance as zero", () => {
    expect(formatAmount(1n, 18)).toBe("<0.000001");
    expect(formatAmount(0n, 18)).toBe("0");
  });
});

describe("shortAmount", () => {
  it("is the usual amount for everything that a person can have", () => {
    expect(shortAmount(1_999_999_999n, 9)).toBe("1.999999");
    expect(shortAmount(10n ** 12n - 1n, 0)).toBe("999,999,999,999");
  });

  it("stays short for the balances of fake tokens", () => {
    expect(shortAmount(1_239_999_999_999n, 0)).toBe("1.23 trillion");
    expect(shortAmount(999_999n * 10n ** 27n, 18)).toBe("999.99 trillion");
    expect(shortAmount(2n ** 256n - 1n, 0)).toBe("999+ trillion");
  });
});

it("shows every digit of an amount that is about to be sent", () => {
  expect(exactAmount(1_234_567_890_123_456_789n, 18)).toBe("1.234567890123456789");
  expect(exactAmount(1n, 18)).toBe("0.000000000000000001");
  expect(exactAmount(5n, 0)).toBe("5");
});

it("shows small sums of money honestly", () => {
  expect(formatMoney(1234.5)).toBe("$1,234.50");
  expect(formatMoney(0.004)).toBe("<$0.01");
  expect(formatMoney(0)).toBe("$0.00");
});
