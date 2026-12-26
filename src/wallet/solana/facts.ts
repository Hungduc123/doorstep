import { getSetComputeUnitLimitInstruction, getSetComputeUnitPriceInstruction } from "@solana-program/compute-budget";
import { getTransferSolInstruction, SYSTEM_PROGRAM_ADDRESS } from "@solana-program/system";
import {
  findAssociatedTokenPda,
  getCreateAssociatedTokenIdempotentInstruction,
  getTransferCheckedInstruction,
  TOKEN_PROGRAM_ADDRESS,
} from "@solana-program/token";
import {
  address,
  appendTransactionMessageInstructions,
  type Blockhash,
  compileTransaction,
  createNoopSigner,
  createTransactionMessage,
  getBase64EncodedWireTransaction,
  type Instruction,
  isOffCurveAddress,
  pipe,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
} from "@solana/kit";
import type { SolanaAddress } from "../address";
import type { Refusal, TransferFacts } from "../check";
import { cleanLabel } from "../token";
import type { SolanaDraft } from "../transfer";
import type { SolanaRpc } from "./rpc";

/** The newer program for tokens. It can do more, and its tokens work the same way for us. */
export const TOKEN_2022_PROGRAM_ADDRESS = address("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");
export const TOKEN_PROGRAMS: readonly SolanaAddress[] = [TOKEN_PROGRAM_ADDRESS, TOKEN_2022_PROGRAM_ADDRESS];
const SYSVARS = address("Sysvar1111111111111111111111111111111111111");

const COMMITMENT = "confirmed";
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
  const { from, to, token, amount } = draft;
  const [[sender, recipient, mint], held, price, smallest] = await Promise.all([
    readAccounts(rpc, token.address ? [from, to, token.address] : [from, to]),
    token.address ? readHoldings(rpc, from, token.address) : [],
    readPrice(rpc, [from, to]),
    rpc.getMinimumBalanceForRentExemption(0n).send(),
  ]);
  const coins = sender?.lamports ?? 0n;
  const about = describeRecipient(to, recipient);
  const signer = createNoopSigner(from);

  const moves: Instruction[] = [];
  /** The accounts that hold the token, on both sides. */
  const sources: Holding[] = [];
  let theirs: SolanaAddress | null = null;
  let theirsBefore = recipient?.lamports ?? 0n;
  let isNew = false;

  if (!token.address) {
    moves.push(getTransferSolInstruction({ source: signer, destination: to, amount }));
  } else {
    const tokenProgram = mint?.owner;
    if (!tokenProgram || !TOKEN_PROGRAMS.includes(tokenProgram)) throw new Error("Solana does not know this token.");
    [theirs] = await findAssociatedTokenPda({ owner: to, tokenProgram, mint: token.address });
    const [account] = await readAccounts(rpc, [theirs]);
    theirsBefore = amountIn(account);
    isNew = account === null;
    // It does nothing if somebody else opens it first.
    if (isNew) {
      moves.push(
        getCreateAssociatedTokenIdempotentInstruction({ payer: signer, ata: theirs, owner: to, mint: token.address, tokenProgram }),
      );
    }
    let left = amount;
    for (const holding of held) {
      if (left === 0n) break;
      const part = left < holding.amount ? left : holding.amount;
      moves.push(
        getTransferCheckedInstruction(
          { source: holding.address, mint: token.address, destination: theirs, authority: signer, amount: part, decimals: token.decimals },
          { programAddress: tokenProgram },
        ),
      );
      sources.push(holding);
      left -= part;
    }
  }

  const senderBefore = token.address ? held.reduce((sum, holding) => sum + holding.amount, 0n) : coins;
  const facts = {
    source: "tried" as const,
    coins,
    recipient: { before: theirsBefore, after: theirsBefore, ...about },
    sender: { before: senderBefore, after: senderBefore },
  };
  if (senderBefore < amount) return { facts: { ...facts, fee: SIGNATURE_FEE, refusal: { kind: "balance" } }, instructions: [] };

  const watched = [...(theirs ? [theirs] : []), ...sources.map((source) => source.address)];
  // An account without a single coin cannot even try. The fee is what is missing then, and it is not large.
  const trial = coins < SIGNATURE_FEE ? null : await tryIt(rpc, from, moves, watched);
  const units = Math.ceil(((trial?.units ?? 30_000) * 3) / 2) + 5_000;
  const fee = SIGNATURE_FEE + (BigInt(units) * price + 999_999n) / 1_000_000n;
  const instructions = [
    getSetComputeUnitLimitInstruction({ units }),
    getSetComputeUnitPriceInstruction({ microLamports: price }),
    ...moves,
  ];

  const toYourself = from === to;
  const [theirAccount, ...ownAccounts] = trial?.accounts ?? [];
  const deposit = isNew ? (theirAccount?.lamports ?? (await rpc.getMinimumBalanceForRentExemption(165n).send())) : 0n;
  const left = coins - fee - deposit - (token.address || toYourself ? 0n : amount);
  // Without the coins to pay for it the trial fails too. The check then says what is missing, and that says more.
  const isShort = left < 0n;
  // An account has to keep a little, or nothing at all. The trial has only paid a part of the fee.
  const isAlmostEmpty = left > 0n && left < smallest;
  const refusal = isShort ? null : (trial?.refusal ?? (isAlmostEmpty ? ({ kind: "leaves-too-little" } as const) : null));

  if (refusal) return { facts: { ...facts, fee, deposit, refusal }, instructions };
  const moved = toYourself ? 0n : amount;
  const after =
    trial && theirs && !isShort
      ? {
          // Some tokens keep a part of every transfer, so this comes from the trial and not from the amount.
          recipient: amountIn(theirAccount ?? null),
          sender: senderBefore - sources.reduce((sum, { amount: before }, index) => sum + before - amountIn(ownAccounts[index]), 0n),
        }
      : { recipient: theirsBefore + moved, sender: senderBefore - moved };
  return {
    facts: {
      ...facts,
      fee,
      deposit,
      refusal: null,
      recipient: { ...facts.recipient, after: after.recipient },
      sender: { before: senderBefore, after: after.sender },
    },
    instructions,
  };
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

async function tryIt(rpc: SolanaRpc, from: SolanaAddress, moves: readonly Instruction[], watched: readonly SolanaAddress[]) {
  const instructions = [getSetComputeUnitLimitInstruction({ units: TRIAL_UNITS }), getSetComputeUnitPriceInstruction({ microLamports: 0n }), ...moves];
  const { value } = await rpc
    .simulateTransaction(getBase64EncodedWireTransaction(toTransaction(from, instructions, NO_BLOCKHASH)), {
      encoding: "base64",
      commitment: COMMITMENT,
      replaceRecentBlockhash: true,
      accounts: { encoding: "jsonParsed", addresses: watched },
    })
    .send();
  return {
    units: Number(value.unitsConsumed ?? TRIAL_UNITS),
    accounts: (value.accounts ?? []) as (Account | null)[],
    refusal: value.err ? explainError(value.err, value.logs) : null,
  };
}

/** The parts of an account that matter here. A program can keep anything in `data`. */
type Account = { lamports: bigint; owner: SolanaAddress; executable: boolean; data: unknown };
type Holding = { address: SolanaAddress; amount: bigint };

async function readAccounts(rpc: SolanaRpc, addresses: readonly SolanaAddress[]): Promise<(Account | null)[]> {
  const { value } = await rpc.getMultipleAccounts([...addresses], { encoding: "jsonParsed", commitment: COMMITMENT }).send();
  return value as (Account | null)[];
}

const amountIn = (account: Account | null): bigint => {
  const data = account?.data as { parsed?: { info?: { tokenAmount?: { amount?: string } } } } | undefined;
  return BigInt(data?.parsed?.info?.tokenAmount?.amount ?? 0);
};

/** Somebody can keep one token in several places. The largest comes first, so that one is usually enough. */
async function readHoldings(rpc: SolanaRpc, owner: SolanaAddress, mint: SolanaAddress): Promise<Holding[]> {
  const { value } = await rpc.getTokenAccountsByOwner(owner, { mint }, { encoding: "jsonParsed", commitment: COMMITMENT }).send();
  return value
    .map(({ pubkey, account }) => ({ address: pubkey, amount: amountIn(account as Account) }))
    .filter(({ amount }) => amount > 0n)
    .sort((a, b) => (a.amount < b.amount ? 1 : -1))
    .slice(0, 5);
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
export function explainError(error: unknown, logs: readonly string[] | null): Refusal {
  const rent = (error as { InsufficientFundsForRent?: { account_index?: number | bigint } }).InsufficientFundsForRent;
  // The first account is always the one that pays.
  if (rent) return { kind: Number(rent.account_index) === 0 ? "leaves-too-little" : "too-little" };
  if (error === "InsufficientFundsForFee" || error === "AccountNotFound") return { kind: "balance" };

  const detail = (error as { InstructionError?: [unknown, unknown] }).InstructionError?.[1];
  const code = Number((detail as { Custom?: number | bigint } | undefined)?.Custom ?? NaN);
  if (code === SHORT_OF_FUNDS) return { kind: "balance" };
  if (code === FROZEN) return { kind: "blocked" };

  const words = logs?.flatMap((line) => /^Program log: Error: (.+)$/.exec(line)?.[1] ?? []).at(-1) ?? (typeof detail === "string" ? detail : "");
  return words ? { kind: "other", words: cleanLabel(words, 120) } : { kind: "no-reason" };
}
