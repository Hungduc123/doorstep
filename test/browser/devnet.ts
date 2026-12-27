import { createHash } from "node:crypto";
import { getBase58Decoder, getPublicKeyFromAddress, getTransactionDecoder, type SignatureBytes, verifySignature } from "@solana/kit";
import { parseTransferSolInstruction, SYSTEM_PROGRAM_ADDRESS } from "@solana-program/system";
import { CORE } from "@/wallet/solana/programs";
import type { SolanaTransaction } from "@/server/solana-moves";
import type { SolanaAddress } from "@/wallet/address";
import { readWire, wallet } from "../support/fake-solana";
import { coreAsset, raw } from "../support/solana-nfts";

const START = 2_000_000_000;
const HEIGHT = 1_000;

/**
 * Plays Solana Devnet. Everybody starts with 2 SOL and a kite, which is a Core NFT.
 * It only knows how to move those, and it checks the signature first, so an
 * approved transfer really happens.
 */
export function startDevnet() {
  const balances = new Map<string, number>();
  const landed: SolanaTransaction[] = [];
  /** Who has which kite. */
  const kites = new Map<SolanaAddress, SolanaAddress>();
  const kiteFor = (owner: SolanaAddress) => getBase58Decoder().decode(createHash("sha256").update(owner).digest()) as SolanaAddress;
  const describeKite = (id: SolanaAddress) => ({ id, interface: "MplCoreAsset", content: { metadata: { name: "Phoenix Kite" } } });
  const accountOf = (address: SolanaAddress, owners: ReadonlyMap<SolanaAddress, SolanaAddress> = kites) => {
    const owner = owners.get(address);
    return owner ? raw(CORE, coreAsset(owner, "Phoenix Kite", null, "")) : wallet(balanceOf(address));
  };
  /** Who has them after these steps. Only the owner can give one away. */
  const withMoved = (steps: ReturnType<typeof readWire>["steps"]) => {
    const owners = new Map(kites);
    for (const { program, accounts, data } of steps) {
      if (program !== CORE) continue;
      const [kite, , , owner, to] = accounts;
      if (data[0] !== 14 || owners.get(kite) !== owner) throw new Error("This kite is not yours");
      owners.set(kite, to);
    }
    return owners;
  };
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
    for (const [kite, owner] of withMoved(steps)) kites.set(kite, owner);
    const given = steps
      .filter(({ program }) => program === CORE)
      .map(({ program, accounts, data }) => ({ programId: program, accounts, data: getBase58Decoder().decode(Uint8Array.from(data)) }));
    const id = getBase58Decoder().decode(signature);
    landed.unshift({
      blockTime: Math.floor(Date.now() / 1000),
      transaction: {
        signatures: [id],
        message: {
          accountKeys: [...moves.flatMap(({ source, destination }) => [source, destination]), ...given.flatMap(({ accounts }) => accounts)],
          instructions: [...moves.map((info) => ({ program: "system", parsed: { type: "transfer", info } })), ...given],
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
    getMultipleAccounts: ([addresses]) => ({ value: addresses.map((address: SolanaAddress) => accountOf(address)) }),
    getRecentPrioritizationFees: () => [],
    getMinimumBalanceForRentExemption: () => 890_880,
    simulateTransaction: ([wire, { accounts }]) => {
      const owners = withMoved(readWire(wire).steps);
      const seen = accounts.addresses.map((address: SolanaAddress) => accountOf(address, owners));
      return { value: { err: null, logs: [], accounts: seen, unitsConsumed: 450 } };
    },
    getLatestBlockhash: () => ({ value: { blockhash: "GfVcyD4kkTrj4bKc7WA9sZCin9JDbdT458zqAz2zhJgi", lastValidBlockHeight: HEIGHT + 150 } }),
    getBlockHeight: () => HEIGHT,
    getSignatureStatuses: ([ids]) => ({
      value: ids.map((id: string) =>
        landed.some(({ transaction }) => transaction.signatures[0] === id) ? { slot: 1, confirmations: 1, err: null, confirmationStatus: "confirmed" } : null,
      ),
    }),
    getTransactionsForAddress: ([address]) => ({ data: landed.filter(isAbout(address)), paginationToken: null }),
    sendTransaction: ([wire]) => send(wire),
    // This one has names for what it wants to know.
    getAssetsByOwner: (asked) => {
      const { ownerAddress: owner } = asked as unknown as { ownerAddress: SolanaAddress };
      const kite = kiteFor(owner);
      if (!kites.has(kite)) kites.set(kite, owner);
      return { items: [...kites].flatMap(([id, who]) => (who === owner ? [describeKite(id)] : [])) };
    },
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
