import {
  createSolanaRpcFromTransport,
  getBase64Encoder,
  getCompiledTransactionMessageDecoder,
  getTransactionDecoder,
  type RpcTransport,
  SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR,
  SolanaError,
} from "@solana/kit";
import type { SolanaAddress } from "@/wallet/address";
import { TOKEN_PROGRAMS } from "@/wallet/solana/accounts";
import type { SolanaRpc } from "@/wallet/solana/rpc";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- tests look inside the parameters
type Answer = (params: any[]) => unknown;

/** What a node answers when it does not agree. */
export class Refused extends Error {
  constructor(
    readonly code: number,
    readonly data?: unknown,
  ) {
    super(`Refused with ${code}`);
  }
}

/** The server between the browser and the node answers with this status. */
export const httpError = (statusCode: number) =>
  new SolanaError(SOLANA_ERROR__RPC__TRANSPORT_HTTP_ERROR, { statusCode, message: "", headers: new Headers() });

/** Stands in for a Solana node. What a test does not expect is an error. */
export function fakeSolana(answers: Record<string, Answer>) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the same
  const asked: { method: string; params: any[] }[] = [];
  const transport = async ({ payload }: Parameters<RpcTransport>[0]) => {
    const { id, method, params } = payload as { id: string; method: string; params: never[] };
    asked.push({ method, params });
    if (!answers[method]) throw new Error(`Not expected: ${method}`);
    try {
      return { jsonrpc: "2.0", id, result: await answers[method](params) };
    } catch (error) {
      if (!(error instanceof Refused)) throw error;
      return { jsonrpc: "2.0", id, error: { code: error.code, message: error.message, data: error.data } };
    }
  };
  return { rpc: createSolanaRpcFromTransport(transport as RpcTransport) as SolanaRpc, asked, answers };
}

const SYSTEM = "11111111111111111111111111111111";

export const wallet = (lamports: number) => ({ lamports, owner: SYSTEM, executable: false, data: ["", "base64"] });
export const program = () => ({ lamports: 1, owner: "BPFLoaderUpgradeab1e11111111111111111111111", executable: true, data: ["", "base64"] });
export const mint = (tokenProgram: SolanaAddress = TOKEN_PROGRAMS[0]) => ({ lamports: 1, owner: tokenProgram, executable: false, data: { parsed: { info: { decimals: 6 } } } });
export const holding = (amount: number, lamports = 2_039_280, tokenProgram: SolanaAddress = TOKEN_PROGRAMS[0]) => ({
  lamports,
  owner: tokenProgram,
  executable: false,
  data: { parsed: { info: { tokenAmount: { amount: String(amount), decimals: 6 } } } },
});

/** Reads a transaction as it goes over the wire: the accounts, and what every step does with them. */
export function readWire(wire: string) {
  const { messageBytes } = getTransactionDecoder().decode(getBase64Encoder().encode(wire));
  const message = getCompiledTransactionMessageDecoder().decode(messageBytes);
  if (!("instructions" in message)) throw new Error("This version is not expected");
  const accounts = message.staticAccounts;
  return {
    payer: accounts[0],
    lifetime: message.lifetimeToken,
    steps: message.instructions.map(({ programAddressIndex, accountIndices = [], data = new Uint8Array() }) => ({
      program: accounts[programAddressIndex],
      accounts: accountIndices.map((index) => accounts[index]),
      data: Array.from(data),
    })),
  };
}
