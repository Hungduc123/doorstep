import { createPublicClient, custom, encodeFunctionResult, parseGwei, type PublicClient } from "viem";
import { base, mainnet } from "viem/chains";
import { expect, it } from "vitest";
import { transferFee } from "@/wallet/fee";
import type { TransferDraft } from "@/wallet/transfer";

const draft: TransferDraft = {
  from: "0x82c42AAf30665C64470129f8c6b2e90E52E4a603",
  to: "0x9f91DA9b434813122606F5E8961296a80622dA61",
  amount: 1n,
  token: { chainId: 8453, address: null, symbol: "ETH", name: "Ether", decimals: 18, balance: 1n, price: null, logo: null },
};

/** Answers with fixed prices: 10 gwei for the block, 1 for the tip, and a data fee of 5,000 gwei. */
const clientOn = (chain: typeof base | typeof mainnet, asked: string[] = []) =>
  createPublicClient({
    chain,
    transport: custom({
      async request({ method }) {
        asked.push(method);
        if (method === "eth_getBlockByNumber") return { baseFeePerGas: "0x2540be400", number: "0x1", timestamp: "0x1", transactions: [] };
        if (method === "eth_maxPriorityFeePerGas") return "0x3b9aca00";
        if (method === "eth_call") {
          return encodeFunctionResult({
            abi: [{ type: "function", name: "getL1Fee", stateMutability: "view", inputs: [{ name: "", type: "bytes" }], outputs: [{ name: "", type: "uint256" }] }],
            result: parseGwei("5000"),
          });
        }
        throw new Error(`Not expected: ${method}`);
      },
    }),
  }) as PublicClient;

it("adds the data fee on Base, and leaves room for prices to move", async () => {
  // 21,000 gas and a fifth more, at 1.2 times the block price plus the tip.
  const execution = 25_200n * parseGwei("13");
  expect(await transferFee(clientOn(mainnet), draft, 21_000n)).toBe(execution);
  expect(await transferFee(clientOn(base), draft, 21_000n)).toBe(execution + parseGwei("6000"));
});

it("does not ask for a data fee on Ethereum", async () => {
  const asked: string[] = [];
  await transferFee(clientOn(mainnet, asked), draft, 21_000n);
  expect(asked).not.toContain("eth_call");
});
