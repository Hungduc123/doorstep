import { getTransferSolInstruction } from "@solana-program/system";
import {
  findAssociatedTokenPda,
  getCreateAssociatedTokenIdempotentInstruction,
  getTransferCheckedInstruction,
} from "@solana-program/token";
import { createNoopSigner, type Instruction } from "@solana/kit";
import type { SolanaAddress } from "../address";
import type { Refusal } from "../check";
import type { SolanaDraft } from "../transfer";
import { type Account, amountIn, type Holding, readAccounts, readHoldings } from "./accounts";
import type { SolanaRpc } from "./rpc";

/** How much of it the two sides have. */
export type Sides = { sender: bigint; recipient: bigint };

export type Refusals = Readonly<Record<number, Refusal["kind"]>>;

/** One way to bring something to somebody else. Every kind of asset on Solana has its own. */
export type Way = {
  moves: readonly Instruction[];
  before: Sides;
  /** Accounts to look at after the trial run. */
  watched: readonly SolanaAddress[];
  /** What both have then, or null if these accounts do not say. */
  after: ((find: (address: SolanaAddress) => Account | null) => Sides) | null;
  /** Accounts that do not exist yet, with their size. The sender pays for them. */
  opens: readonly { address: SolanaAddress; size: bigint }[];
  /** What the numbers mean that the program answers when it refuses. */
  refusals?: Refusals;
};

/** The size of an account that holds a token. Some are larger, and the trial run then says how much that costs. */
export const HOLDING_SIZE = 165n;

/** The place where somebody keeps a token by default. */
export async function findPlace(rpc: SolanaRpc, owner: SolanaAddress, mint: SolanaAddress, tokenProgram: SolanaAddress) {
  const [address] = await findAssociatedTokenPda({ owner, tokenProgram, mint });
  const [account] = await readAccounts(rpc, [address]);
  return { address, isNew: account === null, amount: amountIn(account) };
}

export const wayForCoins = ({ from, to, amount }: SolanaDraft, before: Sides): Way => ({
  moves: [getTransferSolInstruction({ source: createNoopSigner(from), destination: to, amount })],
  before,
  watched: [],
  after: null,
  opens: [],
});

export async function wayForToken(rpc: SolanaRpc, { from, to, token, amount }: SolanaDraft, mint: SolanaAddress, tokenProgram: SolanaAddress): Promise<Way> {
  const [held, theirs] = await Promise.all([readHoldings(rpc, from, mint), findPlace(rpc, to, mint, tokenProgram)]);
  const signer = createNoopSigner(from);
  const moves: Instruction[] = [];
  // It does nothing if somebody else opens it first.
  if (theirs.isNew) {
    moves.push(getCreateAssociatedTokenIdempotentInstruction({ payer: signer, ata: theirs.address, owner: to, mint, tokenProgram }));
  }
  const sources: Holding[] = [];
  let left = amount;
  for (const holding of held) {
    if (left === 0n) break;
    const part = left < holding.amount ? left : holding.amount;
    moves.push(
      getTransferCheckedInstruction(
        { source: holding.address, mint, destination: theirs.address, authority: signer, amount: part, decimals: token.decimals },
        { programAddress: tokenProgram },
      ),
    );
    sources.push(holding);
    left -= part;
  }

  const all = held.reduce((sum, holding) => sum + holding.amount, 0n);
  return {
    moves,
    before: { sender: all, recipient: theirs.amount },
    watched: [theirs.address, ...sources.map((source) => source.address)],
    // Some tokens keep a part of every transfer, so this comes from the trial and not from the amount.
    after: (find) => ({
      recipient: amountIn(find(theirs.address)),
      sender: all - sources.reduce((sum, source) => sum + source.amount - amountIn(find(source.address)), 0n),
    }),
    opens: theirs.isNew ? [{ address: theirs.address, size: HOLDING_SIZE }] : [],
  };
}
