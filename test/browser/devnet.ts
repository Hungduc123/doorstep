import { getBase58Decoder, getPublicKeyFromAddress, getTransactionDecoder, type SignatureBytes, verifySignature } from "@solana/kit";
import { parseTransferSolInstruction, SYSTEM_PROGRAM_ADDRESS } from "@solana-program/system";
import type { SolanaTransaction } from "@/server/solana";
import { readWire, wallet } from "../support/fake-solana";

const START = 2_000_000_000;
const HEIGHT = 1_000;

/**
 * Plays Solana Devnet. Everybody starts with 2 SOL. It only knows how to move SOL,
 * and it checks the signature first, so an approved transfer really happens.
 */
export function startDevnet() {
  const balances = new Map<string, number>();
  const landed: SolanaTransaction[] = [];
  const balanceOf = (address: string) => balances.get(address) ?? START;

  async function send(wire: string) {
    const { payer, steps } = readWire(wire);
    const { messageBytes, signatures } = getTransactionDecoder().decode(Buffer.from(wire, "base64"));
    const signature = signatures[payer] as SignatureBytes | null;
    const isSigned = signature && (await verifySignature(await getPublicKeyFromAddress(payer), signature, messageBytes));
    if (!isSigned) throw new Error("Transaction signature verification failure");

    const moves = steps
      .filter(({ program }) => program === SYSTEM_PROGRAM_ADDRESS)
      .map(({ program, accounts: [source, destination], data }) => {
        const accounts = [source, destination].map((address) => ({ address, role: 1 as const }));
        const step = parseTransferSolInstruction({ programAddress: program, accounts, data: Uint8Array.from(data) });
        return { source, destination, lamports: Number(step.data.amount) };
      });
    for (const { source, destination, lamports } of moves) {
      balances.set(source, balanceOf(source) - lamports);
      balances.set(destination, balanceOf(destination) + lamports);
    }
    const id = getBase58Decoder().decode(signature);
    landed.unshift({
      blockTime: Math.floor(Date.now() / 1000),
      transaction: {
        signatures: [id],
        message: {
          accountKeys: moves.flatMap(({ source, destination }) => [source, destination]),
          instructions: moves.map((info) => ({ program: "system", parsed: { type: "transfer", info } })),
        },
      },
      meta: {},
    });
    return id;
  }

  const isAbout = (address: string) => ({ transaction }: SolanaTransaction) => transaction.message.accountKeys.includes(address);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- every method has parameters of its own
  const answers: Record<string, (params: any[]) => unknown> = {
    getBalance: ([address]) => ({ value: balanceOf(address) }),
    getTokenAccountsByOwner: () => ({ value: [] }),
    getMultipleAccounts: ([addresses]) => ({ value: addresses.map((address: string) => wallet(balanceOf(address))) }),
    getRecentPrioritizationFees: () => [],
    getMinimumBalanceForRentExemption: () => 890_880,
    simulateTransaction: () => ({ value: { err: null, logs: [], accounts: [], unitsConsumed: 450 } }),
    getLatestBlockhash: () => ({ value: { blockhash: "GfVcyD4kkTrj4bKc7WA9sZCin9JDbdT458zqAz2zhJgi", lastValidBlockHeight: HEIGHT + 150 } }),
    getBlockHeight: () => HEIGHT,
    getSignatureStatuses: ([ids]) => ({
      value: ids.map((id: string) =>
        landed.some(({ transaction }) => transaction.signatures[0] === id) ? { slot: 1, confirmations: 1, err: null, confirmationStatus: "confirmed" } : null,
      ),
    }),
    getTransactionsForAddress: ([address]) => ({ data: landed.filter(isAbout(address)), paginationToken: null }),
    sendTransaction: ([wire]) => send(wire),
  };

  return async ({ id, method, params }: { id: number; method: string; params: never[] }) => {
    try {
      if (!answers[method]) throw new Error(`Not expected: ${method}`);
      return { jsonrpc: "2.0", id, result: await answers[method](params) };
    } catch (error) {
      return { jsonrpc: "2.0", id, error: { code: -32003, message: String(error) } };
    }
  };
}
