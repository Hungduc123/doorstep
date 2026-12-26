import type { Address } from "viem";
import { describe, expect, it } from "vitest";
import { differences, findLookAlike, inGroups, readAddress } from "@/wallet/address";

const mai: Address = "0x9f91DA9b434813122606F5E8961296a80622dA61";
const known = [{ name: "Mai", address: mai }];

describe("readAddress", () => {
  it("accepts an address in any capitals that make sense", () => {
    for (const text of [mai, mai.toLowerCase(), `0x${mai.slice(2).toUpperCase()}`, ` ${mai} `]) {
      expect(readAddress(text)).toEqual({ ok: true, address: mai });
    }
  });

  it("notices a single wrong character", () => {
    expect(readAddress(mai.replace("4348", "4349"))).toEqual({ ok: false, problem: "typo" });
  });

  it("says what is wrong", () => {
    expect(readAddress("")).toEqual({ ok: false, problem: "empty" });
    expect(readAddress("mai.eth")).toEqual({ ok: false, problem: "name" });
    expect(readAddress("9f91")).toEqual({ ok: false, problem: "not-an-address" });
    expect(readAddress(mai.slice(0, -1))).toEqual({ ok: false, problem: "length", characters: 39 });
  });
});

describe("findLookAlike", () => {
  const like = (start: number, end: number): Address => {
    const other = Array.from(mai.slice(2).toLowerCase(), (character) => (character === "0" ? "1" : "0"));
    const text = mai.slice(2).toLowerCase();
    return `0x${text.slice(0, start)}${other.slice(start, 40 - end).join("")}${text.slice(40 - end)}`;
  };

  it("finds an address with the same first and last characters", () => {
    expect(findLookAlike("0x9f91C721a4400Ac4C0096d506E352580da33dA61", known)).toBe(known[0]);
    expect(findLookAlike(like(4, 4), known)).toBe(known[0]);
    expect(findLookAlike(like(2, 4), known)).toBe(known[0]);
  });

  it("leaves the real address and ordinary strangers alone", () => {
    expect(findLookAlike(mai, known)).toBeUndefined();
    expect(findLookAlike(mai.toLowerCase() as Address, known)).toBeUndefined();
    expect(findLookAlike(like(2, 3), known)).toBeUndefined();
    expect(findLookAlike(like(10, 0), known)).toBeUndefined();
    expect(findLookAlike("0xE2bAf289cf7674D4c4A21Ba27c482fA9EaBcde28", known)).toBeUndefined();
  });

  it("marks exactly the characters that differ", () => {
    expect(differences(mai, like(4, 4)).map(Number).join("")).toBe(`0000${"1".repeat(32)}0000`);
    expect(differences(mai, mai.toLowerCase() as Address)).not.toContain(true);
  });
});

it("splits an address into groups without losing a character", () => {
  expect(inGroups(mai)).toHaveLength(10);
  expect(`0x${inGroups(mai).join("")}`).toBe(mai);
});
