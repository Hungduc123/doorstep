import { TOKEN_PROGRAM_ADDRESS } from "@solana-program/token";
import { address, getBase64Encoder } from "@solana/kit";
import type { SolanaAddress } from "../address";
import type { SolanaRpc } from "./rpc";

/** The newer program for tokens. It can do more, and its tokens work the same way for us. */
export const TOKEN_2022_PROGRAM_ADDRESS = address("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");
export const TOKEN_PROGRAMS: readonly SolanaAddress[] = [TOKEN_PROGRAM_ADDRESS, TOKEN_2022_PROGRAM_ADDRESS];

export const COMMITMENT = "confirmed";

/** The parts of an account that matter here. A program can keep anything in `data`. */
export type Account = { lamports: bigint; owner: SolanaAddress; executable: boolean; data: unknown };
export type Holding = { address: SolanaAddress; amount: bigint };

export async function readAccounts(rpc: SolanaRpc, addresses: readonly SolanaAddress[]): Promise<(Account | null)[]> {
  const { value } = await rpc.getMultipleAccounts([...addresses], { encoding: "jsonParsed", commitment: COMMITMENT }).send();
  return value as (Account | null)[];
}

export const amountIn = (account: Account | null): bigint => {
  const data = account?.data as { parsed?: { info?: { tokenAmount?: { amount?: string } } } } | undefined;
  return BigInt(data?.parsed?.info?.tokenAmount?.amount ?? 0);
};

/** Nodes only read accounts out for programs that they know. The others come as they are. */
export const bytesIn = (account: Pick<Account, "data"> | null | undefined): Uint8Array => {
  const data = account?.data;
  return Array.isArray(data) && typeof data[0] === "string" ? new Uint8Array(getBase64Encoder().encode(data[0])) : new Uint8Array();
};

/** Somebody can keep one token in several places. The largest comes first, so that one is usually enough. */
export async function readHoldings(rpc: SolanaRpc, owner: SolanaAddress, mint: SolanaAddress): Promise<Holding[]> {
  const { value } = await rpc.getTokenAccountsByOwner(owner, { mint }, { encoding: "jsonParsed", commitment: COMMITMENT }).send();
  return value
    .map(({ pubkey, account }) => ({ address: pubkey, amount: amountIn(account as Account) }))
    .filter(({ amount }) => amount > 0n)
    .sort((a, b) => (a.amount < b.amount ? 1 : -1))
    .slice(0, 5);
}
