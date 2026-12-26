import {
  type Address,
  BaseError,
  decodeErrorResult,
  decodeFunctionResult,
  encodeFunctionData,
  erc20Abi,
  type Hex,
  InsufficientFundsError,
  isHex,
  parseAbi,
  type PublicClient,
} from "viem";
import type { Refusal, TransferFacts } from "./check";
import { transferFee } from "./fee";
import { cleanLabel } from "./token";
import { toRequest, type TransferDraft } from "./transfer";

/** Reads everything the check needs. Nothing here can move money. */
export async function readFacts(client: PublicClient, draft: TransferDraft): Promise<TransferFacts> {
  const [trial, coins, code, transactions] = await Promise.all([
    tryTransfer(client, draft),
    client.getBalance({ address: draft.from }),
    client.getCode({ address: draft.to }),
    client.getTransactionCount({ address: draft.to }),
  ]);
  const { gas, ...result } = trial;
  return {
    ...result,
    coins,
    fee: await transferFee(client, draft, gas),
    recipient: {
      ...result.recipient,
      isContract: isContractCode(code),
      isUsed: transactions > 0 || result.recipient.before > 0n || isContractCode(code),
    },
  };
}

type Trial = Pick<TransferFacts, "refusal" | "source" | "sender"> & {
  recipient: { before: bigint; after: bigint };
  gas: bigint;
};

/**
 * Runs the transfer on the network without signing it (eth_simulateV1) and reads
 * both balances afterwards. Not every network has this, so there is a plan B.
 */
async function tryTransfer(client: PublicClient, draft: TransferDraft): Promise<Trial> {
  try {
    return draft.token.address === null
      ? await tryCoin(client, draft)
      : await tryToken(client, draft, draft.token.address);
  } catch (error) {
    if (isShortOfFunds(error)) return shortOfFunds(client, draft);
    return tryWithoutSimulation(client, draft);
  }
}

async function tryToken(client: PublicClient, draft: TransferDraft, token: Address): Promise<Trial> {
  const balance = (owner: Address) => ({
    account: draft.from,
    to: token,
    data: encodeFunctionData({ abi: erc20Abi, functionName: "balanceOf", args: [owner] }),
  });
  const [block] = await client.simulateBlocks({
    blocks: [
      {
        calls: [
          balance(draft.from),
          balance(draft.to),
          { account: draft.from, ...toRequest(draft) },
          balance(draft.from),
          balance(draft.to),
        ],
      },
    ],
  });
  const [senderBefore, recipientBefore, transfer, senderAfter, recipientAfter] = block.calls;
  const before = readUint(senderBefore.data);
  return {
    source: "tried",
    refusal: transfer.status === "success" ? null : explainRefusal(transfer.data, before >= draft.amount),
    gas: transfer.maxUsedGas ?? transfer.gasUsed,
    sender: { before, after: readUint(senderAfter.data) },
    recipient: { before: readUint(recipientBefore.data), after: readUint(recipientAfter.data) },
  };
}

async function tryCoin(client: PublicClient, draft: TransferDraft): Promise<Trial> {
  const [[block], sender, recipient] = await Promise.all([
    client.simulateBlocks({ blocks: [{ calls: [{ account: draft.from, ...toRequest(draft) }] }] }),
    client.getBalance({ address: draft.from }),
    client.getBalance({ address: draft.to }),
  ]);
  const [transfer] = block.calls;
  const refusal = transfer.status === "success" ? null : explainRefusal(transfer.data, sender >= draft.amount);
  return {
    source: "tried",
    refusal,
    gas: transfer.maxUsedGas ?? transfer.gasUsed,
    ...afterTransfer(draft, sender, recipient, refusal === null),
  };
}

async function tryWithoutSimulation(client: PublicClient, draft: TransferDraft): Promise<Trial> {
  const request = { account: draft.from, ...toRequest(draft) };
  const [sender, recipient] = await Promise.all([
    readBalance(client, draft, draft.from),
    readBalance(client, draft, draft.to),
  ]);
  try {
    await client.call(request);
  } catch (error) {
    const refusal = isShortOfFunds(error) ? { kind: "balance" as const } : refusalFrom(error, sender >= draft.amount);
    if (!refusal) throw error;
    return { source: "worked-out", refusal, gas: 0n, ...afterTransfer(draft, sender, recipient, false) };
  }
  const gas = await client.estimateGas(request);
  return { source: "worked-out", refusal: null, gas, ...afterTransfer(draft, sender, recipient, true) };
}

async function shortOfFunds(client: PublicClient, draft: TransferDraft): Promise<Trial> {
  const [sender, recipient] = await Promise.all([
    readBalance(client, draft, draft.from),
    readBalance(client, draft, draft.to),
  ]);
  return {
    source: "tried",
    refusal: { kind: "balance" },
    gas: 0n,
    ...afterTransfer(draft, sender, recipient, false),
  };
}

function afterTransfer({ from, to, amount }: TransferDraft, sender: bigint, recipient: bigint, moves: boolean) {
  const moved = moves && from.toLowerCase() !== to.toLowerCase() ? amount : 0n;
  return {
    sender: { before: sender, after: sender - moved },
    recipient: { before: recipient, after: recipient + moved },
  };
}

function readBalance(client: PublicClient, { token }: TransferDraft, owner: Address): Promise<bigint> {
  if (token.address === null) return client.getBalance({ address: owner });
  return client.readContract({ address: token.address, abi: erc20Abi, functionName: "balanceOf", args: [owner] });
}

const readUint = (data: Hex | undefined): bigint =>
  decodeFunctionResult({ abi: erc20Abi, functionName: "balanceOf", data: data ?? "0x" });

/** Errors that common token contracts use instead of a sentence. */
const tokenErrors = parseAbi([
  "error ERC20InsufficientBalance(address sender, uint256 balance, uint256 needed)",
  "error ERC20InvalidReceiver(address receiver)",
  "error InsufficientBalance()",
  "error EnforcedPause()",
]);

/** Some old contracts, such as WETH, give no reason at all. Then the balance may explain it. */
export function explainRefusal(data: Hex | undefined, hasEnough: boolean): Refusal {
  const silent: Refusal = { kind: hasEnough ? "no-reason" : "balance" };
  if (!data || data === "0x") return silent;
  let words: string;
  try {
    // The types leave out Error(string), the plain sentence that most contracts use.
    const error: { errorName: string; args?: readonly unknown[] } = decodeErrorResult({ abi: tokenErrors, data });
    words = error.errorName === "Error" ? String(error.args?.[0]) : error.errorName;
  } catch {
    return silent;
  }
  const kind = /exceeds balance|insufficient ?balance/i.test(words)
    ? "balance"
    : /paus/i.test(words)
      ? "paused"
      : /blacklist|blocklist|blocked|denied|frozen|sanction/i.test(words)
        ? "blocked"
        : "other";
  return { kind, words: cleanLabel(words, 120) };
}

/** A refusal carries the contract's answer. Any other error means the network could not be asked. */
function refusalFrom(error: unknown, hasEnough: boolean): Refusal | null {
  if (!(error instanceof BaseError)) return null;
  // The answer can be at any depth, so look for it everywhere before giving up on it.
  let answer: Hex | undefined;
  error.walk((cause) => {
    const { data } = cause as { data?: unknown };
    const found = isHex(data) ? data : (data as { data?: unknown } | null | undefined)?.data;
    if (isHex(found)) answer = found;
    return answer !== undefined;
  });
  const reverted =
    answer !== undefined ||
    error.walk((cause) => (cause as { code?: number }).code === 3 || /revert/i.test((cause as Error).message));
  return reverted ? explainRefusal(answer, hasEnough) : null;
}

const isShortOfFunds = (error: unknown) =>
  error instanceof BaseError && Boolean(error.walk((cause) => cause instanceof InsufficientFundsError));

/**
 * An ordinary account can carry a delegation (EIP-7702). That is still a person's
 * wallet, not a contract that might keep the money.
 */
function isContractCode(code: Hex | undefined): boolean {
  return code !== undefined && code !== "0x" && !code.toLowerCase().startsWith("0xef0100");
}
