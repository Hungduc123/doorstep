import { type Address, encodeFunctionData, erc20Abi, type Hex } from "viem";
import type { Token } from "./token";

export type TransferDraft = {
  from: Address;
  to: Address;
  token: Token;
  amount: bigint;
};

export type TransferRequest = { to: Address; value: bigint; data?: Hex };

/**
 * The one place that turns a draft into a transaction. The check and the wallet
 * both use the result, so the thing that was checked is the thing that is signed.
 */
export function toRequest({ token, to, amount }: Pick<TransferDraft, "token" | "to" | "amount">): TransferRequest {
  if (token.address === null) return { to, value: amount };
  return {
    to: token.address,
    value: 0n,
    data: encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [to, amount] }),
  };
}
