import type { PublicClient } from "viem";
import { estimateL1Fee } from "viem/op-stack";
import { toRequest, type TransferDraft } from "./transfer";

/** Room for the gas a transfer uses to change a little before it is mined. */
const withRoom = (gas: bigint) => (gas * 6n) / 5n;

/** The most a transfer can cost, in the network's own coin. */
export async function transferFee(client: PublicClient, draft: TransferDraft, gas: bigint): Promise<bigint> {
  if (gas === 0n) return 0n;
  const limit = withRoom(gas);
  const [{ maxFeePerGas }, dataFee] = await Promise.all([
    client.estimateFeesPerGas(),
    rollupDataFee(client, draft, limit),
  ]);
  return limit * maxFeePerGas + dataFee;
}

/**
 * Base and Optimism charge a second fee for storing the transaction on Ethereum.
 * It is not part of the gas estimate, and forgetting it makes "Use all" fail.
 */
async function rollupDataFee(client: PublicClient, draft: TransferDraft, gas: bigint): Promise<bigint> {
  if (!client.chain?.contracts?.gasPriceOracle) return 0n;
  const fee = await estimateL1Fee(client, { chain: client.chain, account: draft.from, ...toRequest(draft), gas });
  return withRoom(fee);
}
