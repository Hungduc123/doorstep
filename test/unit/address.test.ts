import type { Address } from "viem";
import { describe, expect, it } from "vitest";
import { differences, findLookAlike, inGroups, isNobody, readAddress, sameAddress, type SolanaAddress, toAddress } from "@/wallet/address";

const mai: Address = "0x9f91DA9b434813122606F5E8961296a80622dA61";
const known = [{ name: "Mai", address: mai }];
const lan = "DNRbnb47E95rS3MxioThHTzBFyaAgpYwyFBG7YzhmSGU" as SolanaAddress;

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

describe("an address on Solana", () => {
  it("is read as it is, because capitals are a part of it", () => {
    expect(readAddress(` ${lan} `)).toEqual({ ok: true, address: lan });
    expect(sameAddress(lan, lan.toLowerCase() as SolanaAddress)).toBe(false);
    expect(sameAddress(mai, mai.toLowerCase() as Address)).toBe(true);
  });

  it("is not good on the other networks, and the other way around", () => {
    expect(readAddress(lan, "solana")).toEqual({ ok: true, address: lan });
    expect(readAddress(lan, "evm")).toEqual({ ok: false, problem: "other-kind", kind: "solana" });
    expect(readAddress(mai, "solana")).toEqual({ ok: false, problem: "other-kind", kind: "evm" });
  });

  it("is not whole when a part is missing", () => {
    expect(readAddress(lan.slice(0, 30), "solana")).toEqual({ ok: false, problem: "length", characters: 30 });
    expect(readAddress(lan.slice(0, 30), "evm")).toEqual({ ok: false, problem: "not-an-address" });
    expect(readAddress(`${lan.slice(0, -1)}0`, "solana")).toEqual({ ok: false, problem: "not-an-address" });
  });

  it("can be nobody's", () => {
    expect(isNobody("11111111111111111111111111111111" as SolanaAddress)).toBe(true);
    expect(isNobody(lan)).toBe(false);
  });
});

it("reads what a program wrote, and nothing else", () => {
  expect(toAddress(mai.toLowerCase())).toBe(mai);
  expect(toAddress(lan)).toBe(lan);
  for (const nonsense of [null, 7, "", "0x12", "hello", lan.slice(1, 30)]) expect(toAddress(nonsense)).toBeNull();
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

  it("finds one on Solana, where a wrong capital is a wrong character", () => {
    const people = [...known, { name: "Lan", address: lan }];
    const fake = `${lan.slice(0, 4)}7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZR${lan.slice(-4)}` as SolanaAddress;
    expect(findLookAlike(fake, people)).toBe(people[1]);
    expect(findLookAlike(lan, people)).toBeUndefined();
    expect(findLookAlike(lan.replace("DNR", "dnr") as SolanaAddress, [people[1]])).toBeUndefined();
  });

  it("compares addresses of different lengths from both ends", () => {
    const shorter = `${lan.slice(0, 20)}${lan.slice(21)}` as SolanaAddress;
    const differs = differences(shorter, lan);
    expect(differs.slice(0, 20)).not.toContain(true);
    expect(differs.slice(-20)).not.toContain(true);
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
  expect(inGroups(lan).join("")).toBe(lan);
});
