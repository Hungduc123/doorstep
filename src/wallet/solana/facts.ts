import { getSetComputeUnitLimitInstruction, getSetComputeUnitPriceInstruction } from "@solana-program/compute-budget";
import { SYSTEM_PROGRAM_ADDRESS } from "@solana-program/system";
import {
  address,
  appendTransactionMessageInstructions,
  type Blockhash,
  compileTransaction,
  createTransactionMessage,
  getBase64EncodedWireTransaction,
  type Instruction,
  isOffCurveAddress,
  isTransactionWithinSizeLimit,
  pipe,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
} from "@solana/kit";
import type { SolanaAddress } from "../address";
import type { Refusal, TransferFacts } from "../check";
import { cleanLabel } from "../token";
import type { SolanaDraft } from "../transfer";
import { type Account, COMMITMENT, readAccounts, TOKEN_PROGRAMS } from "./accounts";
import { wayForNft } from "./nft-ways";
import type { SolanaRpc } from "./rpc";
import { type Refusals, wayForCoins, wayForToken } from "./ways";

const SYSVARS = address("Sysvar1111111111111111111111111111111111111");

/** What the network charges for a signature, in lamports. There are a billion of them in one SOL. */
const SIGNATURE_FEE = 5_000n;
/** Plenty for the trial run. The real transaction asks for what the trial has used, and a bit more. */
const TRIAL_UNITS = 400_000;
/** Millionths of a lamport per unit. A little more than nothing gets a transaction in when Solana is busy. */
const LOWEST_PRICE = 50_000n;
const HIGHEST_PRICE = 2_000_000n;

export type Transfer = {
  facts: TransferFacts;
  /** What the wallet signs. The check has tried exactly these. */
  instructions: readonly Instruction[];
};

/**
 * Works out the transaction, and runs it on the network without signing it
 * (simulateTransaction). Nothing here can move money.
 */
export async function planTransfer(rpc: SolanaRpc, draft: SolanaDraft): Promise<Transfer> {
  const { from, to, token, nft, amount } = draft;
  const asset = token.address;
  const [[sender, recipient, assetAccount = null], price, smallest] = await Promise.all([
    readAccounts(rpc, asset ? [from, to, asset] : [from, to]),
    readPrice(rpc, [from, to]),
    rpc.getMinimumBalanceForRentExemption(0n).send(),
  ]);
  const coins = sender?.lamports ?? 0n;
  const way = !asset
    ? wayForCoins(draft, { sender: coins, recipient: recipient?.lamports ?? 0n })
    : nft
      ? await wayForNft(rpc, draft, asset, assetAccount)
      : await wayForToken(rpc, draft, asset, tokenProgramOf(assetAccount));

  const { before } = way;
  const facts = {
    source: "tried" as const,
    coins,
    recipient: { before: before.recipient, after: before.recipient, ...describeRecipient(to, recipient) },
    sender: { before: before.sender, after: before.sender },
  };
  const refuse = (kind: Refusal["kind"]) => ({ facts: { ...facts, fee: SIGNATURE_FEE, refusal: { kind } }, instructions: [] });
  if (before.sender < amount) return refuse("balance");
  // Some compressed NFTs come with a proof that is longer than a transaction.
  if (!isTransactionWithinSizeLimit(toTrial(from, way.moves))) return refuse("too-large");

  // An account without a single coin cannot even try. The fee is what is missing then, and it is not large.
  const trial = coins < SIGNATURE_FEE ? null : await tryIt(rpc, from, way.moves, way.watched, way.refusals);
  const units = Math.ceil(((trial?.units ?? 30_000) * 3) / 2) + 5_000;
  const fee = SIGNATURE_FEE + (BigInt(units) * price + 999_999n) / 1_000_000n;
  const instructions = [
    getSetComputeUnitLimitInstruction({ units }),
    getSetComputeUnitPriceInstruction({ microLamports: price }),
    ...way.moves,
  ];

  const find = (wanted: SolanaAddress) => trial?.accounts[way.watched.indexOf(wanted)] ?? null;
  const costs = way.opens.map(({ address: place, size }) => find(place)?.lamports ?? rpc.getMinimumBalanceForRentExemption(size).send());
  const deposit = (await Promise.all(costs)).reduce((sum: bigint, cost) => sum + cost, 0n);
  const toYourself = from === to;
  const left = coins - fee - deposit - (asset || toYourself ? 0n : amount);
  // Without the coins to pay for it the trial fails too. The check then says what is missing, and that says more.
  const isShort = left < 0n;
  // An account has to keep a little, or nothing at all. The trial has only paid a part of the fee.
  const isAlmostEmpty = left > 0n && left < smallest;
  const refusal = isShort ? null : (trial?.refusal ?? (isAlmostEmpty ? ({ kind: "leaves-too-little" } as const) : null));

  if (refusal) return { facts: { ...facts, fee, deposit, refusal }, instructions };
  const moved = toYourself ? 0n : amount;
  const after = (!isShort && trial && way.after?.(find)) || { sender: before.sender - moved, recipient: before.recipient + moved };
  return {
    facts: {
      ...facts,
      fee,
      deposit,
      refusal: null,
      recipient: { ...facts.recipient, after: after.recipient },
      sender: { before: before.sender, after: after.sender },
    },
    instructions,
  };
}

function tokenProgramOf(mint: Account | null): SolanaAddress {
  if (!mint || !TOKEN_PROGRAMS.includes(mint.owner)) throw new Error("Solana does not know this token.");
  return mint.owner;
}

/** Everything a wallet needs to show and sign it. */
export const toTransaction = (
  from: SolanaAddress,
  instructions: readonly Instruction[],
  lifetime: { blockhash: Blockhash; lastValidBlockHeight: bigint },
) =>
  compileTransaction(
    pipe(
      createTransactionMessage({ version: 0 }),
      (message) => setTransactionMessageFeePayer(from, message),
      (message) => setTransactionMessageLifetimeUsingBlockhash(lifetime, message),
      (message) => appendTransactionMessageInstructions(instructions, message),
    ),
  );

/** The node puts a real one in its place. */
const NO_BLOCKHASH = { blockhash: "11111111111111111111111111111111" as Blockhash, lastValidBlockHeight: 0n };

const toTrial = (from: SolanaAddress, moves: readonly Instruction[]) =>
  toTransaction(
    from,
    [getSetComputeUnitLimitInstruction({ units: TRIAL_UNITS }), getSetComputeUnitPriceInstruction({ microLamports: 0n }), ...moves],
    NO_BLOCKHASH,
  );

async function tryIt(rpc: SolanaRpc, from: SolanaAddress, moves: readonly Instruction[], watched: readonly SolanaAddress[], refusals?: Refusals) {
  const { value } = await rpc
    .simulateTransaction(getBase64EncodedWireTransaction(toTrial(from, moves)), {
      encoding: "base64",
      commitment: COMMITMENT,
      replaceRecentBlockhash: true,
      accounts: { encoding: "jsonParsed", addresses: watched },
    })
    .send();
  return {
    units: Number(value.unitsConsumed ?? TRIAL_UNITS),
    accounts: (value.accounts ?? []) as (Account | null)[],
    refusal: value.err ? explainError(value.err, value.logs, refusals) : null,
  };
}

function describeRecipient(to: SolanaAddress, account: Account | null) {
  const isWallet = account === null || account.owner === SYSTEM_PROGRAM_ADDRESS;
  return {
    isUsed: account !== null,
    // Some addresses are made by a program and have no key. A shared wallet is one, but so are many dead ends.
    isContract: !isWallet || isOffCurveAddress(to),
    isNoWallet: account !== null && (account.executable || [...TOKEN_PROGRAMS, SYSVARS].includes(account.owner)),
  };
}

/** What others paid lately to get at the same accounts. Most of the time that is nothing. */
async function readPrice(rpc: SolanaRpc, accounts: readonly SolanaAddress[]): Promise<bigint> {
  const paid = await rpc.getRecentPrioritizationFees([...accounts]).send().catch(() => []);
  const prices = paid.map(({ prioritizationFee }) => BigInt(prioritizationFee)).sort((a, b) => (a < b ? -1 : 1));
  const usual = prices[Math.floor(prices.length * 0.75)] ?? 0n;
  return usual < LOWEST_PRICE ? LOWEST_PRICE : usual > HIGHEST_PRICE ? HIGHEST_PRICE : usual;
}

/** Numbers that the programs for tokens use, instead of words. */
const SHORT_OF_FUNDS = 1;
const FROZEN = 17;

/** Turns the answer of a trial run into a reason that a person can read. */
export function explainError(error: unknown, logs: readonly string[] | null, refusals: Refusals = {}): Refusal {
  const rent = (error as { InsufficientFundsForRent?: { account_index?: number | bigint } }).InsufficientFundsForRent;
  // The first account is always the one that pays.
  if (rent) return { kind: Number(rent.account_index) === 0 ? "leaves-too-little" : "too-little" };
  if (error === "InsufficientFundsForFee" || error === "AccountNotFound") return { kind: "balance" };

  const detail = (error as { InstructionError?: [unknown, unknown] }).InstructionError?.[1];
  const code = Number((detail as { Custom?: number | bigint } | undefined)?.Custom ?? NaN);
  if (refusals[code]) return { kind: refusals[code] };
  if (code === SHORT_OF_FUNDS) return { kind: "balance" };
  if (code === FROZEN) return { kind: "blocked" };

  const words = logs?.flatMap((line) => /^Program log: Error: (.+)$/.exec(line)?.[1] ?? []).at(-1) ?? (typeof detail === "string" ? detail : "");
  return words ? { kind: "other", words: cleanLabel(words, 120) } : { kind: "no-reason" };
}
