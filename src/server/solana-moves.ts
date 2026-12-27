import "server-only";
import { SYSTEM_PROGRAM_ADDRESS } from "@solana-program/system";
import { getBase58Encoder, isSignature } from "@solana/kit";
import { type SolanaAddress, toSolanaAddress } from "@/wallet/address";
import type { Transfer } from "@/wallet/history";
import type { Nft } from "@/wallet/nft";
import { BUBBLEGUM, CORE, findCompressed, openBytes } from "@/wallet/solana/programs";

/** Advertisers send less than a cent with a link in it to everybody. In lamports, a billion to one SOL. */
const TOO_LITTLE_TO_MEAN_ANYTHING = 10_000n;

export type Amount = { amount?: string; decimals?: number };
type Parsed = { type?: string; info?: Record<string, unknown> & { tokenAmount?: Amount } };
/** Nodes read steps out for the programs that they know. For the others there is only the raw form. */
type Step = { program?: string; parsed?: Parsed | string; programId?: string; accounts?: string[]; data?: string };
type TokenBalance = { accountIndex: number; mint: string; owner?: string; uiTokenAmount?: Amount };
export type SolanaTransaction = {
  blockTime: number | null;
  transaction: { signatures: string[]; message: { accountKeys: (string | { pubkey: string })[]; instructions: Step[] } };
  meta: {
    innerInstructions?: { index: number; instructions: Step[] }[] | null;
    preTokenBalances?: TokenBalance[] | null;
    postTokenBalances?: TokenBalance[] | null;
  } | null;
};

/** An NFT that is no token. The step that makes one also says what it is called. */
export type Piece = { standard: Nft["standard"]; name?: string; page?: string };

export type Move = Pick<Transfer, "id" | "at" | "from" | "to" | "amount"> & {
  hash: Transfer["hash"];
  /** The token or the NFT. Null for SOL. */
  mint: SolanaAddress | null;
  decimals: number;
  piece?: Piece;
};

/**
 * What came to somebody in one transaction, and what left. Tokens move between
 * accounts that belong to people, so every account is replaced by its owner.
 * Whatever stays with one owner, such as wrapping SOL, did not move for us.
 */
export async function movesIn({ blockTime, transaction, meta }: SolanaTransaction, owner: SolanaAddress): Promise<Move[]> {
  const hash = transaction.signatures[0];
  if (!blockTime || !meta || !isSignature(hash)) return [];
  const keys = transaction.message.accountKeys.map((key) => (typeof key === "string" ? key : key.pubkey));
  const places = new Map(
    [...(meta.preTokenBalances ?? []), ...(meta.postTokenBalances ?? [])].map((balance) => [keys[balance.accountIndex], balance]),
  );
  const ownerOf = (place: unknown) => toSolanaAddress(places.get(place as string)?.owner ?? place);

  const all = new Map<string, Move>();
  const add = (from: SolanaAddress | null, to: SolanaAddress | null, amount: bigint, mint: SolanaAddress | null, decimals: number, piece?: Piece) => {
    if (!from || !to || amount <= 0n || (from === owner) === (to === owner)) return;
    // A trade can take many small steps between the same two.
    const key = [from, to, mint].join();
    const known = all.get(key);
    if (known) known.amount += amount;
    else all.set(key, { id: `${hash}:${all.size}`, hash, at: blockTime * 1000, from, to, amount, mint, decimals, ...(piece && { piece }) });
  };

  const steps = transaction.message.instructions.flatMap((instruction, index) => [
    instruction,
    ...(meta.innerInstructions?.filter((inner) => inner.index === index).flatMap((inner) => inner.instructions) ?? []),
  ]);
  for (const [index, step] of steps.entries()) {
    if (step.programId === CORE || step.programId === BUBBLEGUM) {
      const moved = await (step.programId === CORE ? readCoreStep(step) : readTreeStep(step, steps.slice(index + 1))).catch(() => null);
      if (moved) add(moved.from, moved.to, 1n, moved.nft, 0, moved.piece);
      continue;
    }
    const { program, parsed } = step;
    if (typeof parsed !== "object" || !parsed.info) continue;
    const { type = "", info } = parsed;
    if (program === "system" && (type === "transfer" || type === "transferWithSeed")) {
      add(ownerOf(info.source), ownerOf(info.destination), readAmount(info.lamports), null, 9);
    }
    if (program !== "spl-token" && program !== "spl-token-2022") continue;
    const place = places.get((type.startsWith("mint") || type.startsWith("burn") ? info.account : info.source) as string) ?? places.get(info.destination as string);
    const mint = toSolanaAddress(info.mint ?? place?.mint);
    const decimals = info.tokenAmount?.decimals ?? place?.uiTokenAmount?.decimals;
    if (!mint || typeof decimals !== "number") continue;
    const amount = readAmount(info.tokenAmount?.amount ?? info.amount);
    const authority = places.has(info.source as string) ? ownerOf(info.source) : toSolanaAddress(info.authority ?? info.multisigAuthority);
    // New tokens come from nobody, and burned ones go there.
    if (/^transfer(Checked(WithFee)?)?$/.test(type)) add(authority, ownerOf(info.destination), amount, mint, decimals);
    else if (/^mintTo(Checked)?$/.test(type)) add(NOBODY, ownerOf(info.account), amount, mint, decimals);
    else if (/^burn(Checked)?$/.test(type)) add(ownerOf(info.account), NOBODY, amount, mint, decimals);
  }
  return [...all.values()].filter(({ mint, to, amount }) => mint || to !== owner || amount >= TOO_LITTLE_TO_MEAN_ANYTHING);
}

export function readAmount(value: unknown): bigint {
  return typeof value === "string" || typeof value === "number" ? BigInt(/^\d+$/.test(String(value)) ? value : 0) : 0n;
}

const NOBODY = SYSTEM_PROGRAM_ADDRESS;

type Moved = { nft: SolanaAddress; from: SolanaAddress | null; to: SolanaAddress | null; piece: Piece };

const bytesOf = (step: Step) => new Uint8Array(getBase58Encoder().encode(step.data ?? ""));

const [CORE_CREATE, CORE_BURN, CORE_TRANSFER, CORE_CREATE_2] = [0, 12, 14, 20];

/** The steps of Core. Its own address stands for an account that was left out. */
async function readCoreStep(step: Step): Promise<Moved | null> {
  const at = (index: number) => (step.accounts?.[index] === CORE ? null : toSolanaAddress(step.accounts?.[index]));
  const nft = at(0);
  const read = openBytes(bytesOf(step));
  const kind = read.small();
  const piece: Piece = { standard: "Core NFT" };
  if (!nft) return null;
  if (kind === CORE_TRANSFER) return { nft, from: at(3) ?? at(2), to: at(4), piece };
  if (kind === CORE_BURN) return { nft, from: at(3) ?? at(2), to: NOBODY, piece };
  if (kind !== CORE_CREATE && kind !== CORE_CREATE_2) return null;
  read.skip(1);
  return { nft, from: NOBODY, to: at(4) ?? at(3), piece: { ...piece, name: read.text(), page: read.text() } };
}

/** The steps of Bubblegum that matter here. The numbers are the places of accounts. */
const TREE_STEPS: Record<string, { owner: number; to?: number; tree: number; isSecond?: boolean } | { madeFor: number }> = {
  a334c8e78c0345ba: { owner: 1, to: 3, tree: 4 },
  "772806ebeaddf831": { owner: 3, to: 5, tree: 6, isSecond: true },
  "746e1d386bdb2a5d": { owner: 1, tree: 3 },
  "73d222f0e88fb710": { owner: 3, tree: 5, isSecond: true },
  "9162c076b8937668": { madeFor: 1 },
  "9912b22fc59e560f": { madeFor: 1 },
  "78791792ad6ec7cd": { madeFor: 4 },
};

async function readTreeStep(step: Step, later: Step[]): Promise<Moved | null> {
  const bytes = bytesOf(step);
  const kind = TREE_STEPS[Buffer.from(bytes.subarray(0, 8)).toString("hex")];
  if (!kind) return null;
  const at = (index: number) => toSolanaAddress(step.accounts?.[index]);
  const piece: Piece = { standard: "Compressed NFT" };
  const read = openBytes(bytes);
  read.skip(8);

  if ("madeFor" in kind) {
    const [name, , page] = [read.text(), read.text(), read.text()];
    // Its number is only in the log, which the program writes right after this step.
    const end = later.findIndex(({ programId }) => programId === BUBBLEGUM);
    const nft = later.slice(0, end < 0 ? undefined : end).map(readLog).find((found) => found !== null);
    return nft ? { nft, from: NOBODY, to: at(kind.madeFor), piece: { ...piece, name, page } } : null;
  }
  const tree = at(kind.tree);
  read.skip(96);
  if (kind.isSecond) {
    read.maybe(() => read.skip(32));
    read.maybe(() => read.skip(1));
  }
  if (!tree) return null;
  return { nft: await findCompressed(tree, read.large()), from: at(kind.owner), to: kind.to === undefined ? NOBODY : at(kind.to), piece };
}

const LOGS = ["noopb9bkMVfRPU8AsbpTUg8AQkHtKwMYZiFUjNRtMmV", "mnoopTCrg4p8ry25e4bcWA9XZjbNjMTfgYVGGEdRsf3"];
/** What Bubblegum writes about an NFT is always this long, in its first and in its second version. */
const LOG_SIZES = [209, 274];

function readLog(step: Step): SolanaAddress | null {
  if (!step.programId || !LOGS.includes(step.programId)) return null;
  const bytes = bytesOf(step);
  if (!LOG_SIZES.includes(bytes.length)) return null;
  const read = openBytes(bytes);
  read.skip(9);
  return read.address();
}
