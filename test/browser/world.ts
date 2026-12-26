import { type Address, erc20Abi, type Hex, toHex, zeroAddress } from "viem";
import { type Chain, startChain } from "../support/chain";
import { testUSD } from "../support/contracts";
import { type Ask, startFakeAlchemy, TEST_KEY } from "../support/fake-alchemy";

/**
 * Everything around the app: a real EVM network on this machine that plays
 * Base Sepolia, and a stand-in for Alchemy that reads from it. The app itself is
 * the production build, with nothing in it replaced.
 */
const ALCHEMY_PORT = 8622;
export const CHAIN_PORT = 8621;
export const APP_URL = "http://localhost:3210";
export const env = {
  ALCHEMY_API_KEY: TEST_KEY,
  ALCHEMY_DATA_URL: `http://127.0.0.1:${ALCHEMY_PORT}/data/v1`,
  ALCHEMY_RPC_URL: `http://127.0.0.1:${ALCHEMY_PORT}/rpc/{network}/v2`,
  SESSION_SECRET: "a-secret-that-only-the-tests-use-0123456789",
  NEXT_TELEMETRY_DISABLED: "1",
};

/** The first contract of Anvil's first account always gets this address. */
export const USDC: Address = "0x5FbDB2315678afecb367f032d93F642f64180aa3";

/** Base has a contract at this address that says what the second part of the fee is. This one always says 5 gwei. */
const GAS_PRICE_ORACLE: Address = "0x420000000000000000000000000000000000000F";
const ALWAYS_FIVE_GWEI: Hex = "0x64012a05f20060005260206000f3";

export default async function start() {
  const chain = await startChain(CHAIN_PORT);
  try {
    const alchemy = await prepare(chain);
    return async () => {
      await alchemy.stop();
      chain.stop();
    };
  } catch (error) {
    chain.stop();
    throw error;
  }
}

async function prepare(chain: Chain) {
  const usdc = await chain.deploy(testUSD);
  if (usdc !== USDC) throw new Error(`The test token is at ${usdc}. Is another test run still open?`);
  await chain.client.setCode({ address: GAS_PRICE_ORACLE, bytecode: ALWAYS_FIVE_GWEI });

  const token = (network: string, tokenAddress: Address | null, balance: bigint, symbol: string, decimals: number, usd?: string) => ({
    network,
    tokenAddress,
    tokenBalance: toHex(balance),
    tokenMetadata: { symbol, name: symbol, decimals, logo: null },
    tokenPrices: usd ? [{ currency: "usd", value: usd }] : [],
  });

  const listTokens = async ({ body }: Ask) => {
    const [{ address, networks }] = body.addresses as { address: Address; networks: string[] }[];
    const tokens = [];
    if (networks.includes("eth-mainnet")) {
      tokens.push(token("eth-mainnet", null, 5n * 10n ** 17n, "ETH", 18, "3000"));
      tokens.push(token("eth-mainnet", zeroAddress.replace(/0$/, "1") as Address, 10n ** 24n, "FREE", 18));
    }
    if (networks.includes("base-sepolia")) {
      const [eth, usdcBalance] = await Promise.all([
        chain.client.getBalance({ address }),
        chain.client.readContract({ address: USDC, abi: erc20Abi, functionName: "balanceOf", args: [address] }),
      ]);
      tokens.push(token("base-sepolia", null, eth, "ETH", 18), token("base-sepolia", USDC, usdcBalance, "USDC", 6));
    }
    return { body: { data: { tokens } } };
  };

  /** Alchemy's own methods, answered from what the network has recorded. */
  const listTransfers = async ({ fromAddress, toAddress }: { fromAddress?: Address; toAddress?: Address }) => {
    const logs = await chain.client.getContractEvents({
      address: USDC,
      abi: erc20Abi,
      eventName: "Transfer",
      args: { from: fromAddress, to: toAddress },
      fromBlock: 0n,
    });
    const transfers = await Promise.all(
      logs.toReversed().map(async ({ args, blockNumber, transactionHash, logIndex }) => ({
        uniqueId: `${transactionHash}:log:${logIndex}`,
        hash: transactionHash,
        from: args.from,
        to: args.to,
        asset: "USDC",
        category: "erc20",
        rawContract: { value: toHex(args.value!), address: USDC, decimal: "0x6" },
        metadata: { blockTimestamp: new Date(Number((await chain.client.getBlock({ blockNumber })).timestamp) * 1000).toISOString() },
      })),
    );
    return { transfers };
  };
  type Call = { id: number; method: string; params: never[] };
  const answerItself = async ({ id, method, params }: Call, network: string | null) => ({
    jsonrpc: "2.0",
    id,
    result:
      method === "alchemy_getTokenMetadata"
        ? { symbol: "USDC", name: "USDC", decimals: 6, logo: null }
        : network === "base-sepolia"
          ? await listTransfers(params[0])
          : { transfers: [] },
  });

  const passOn = async ({ network, body }: Ask) => {
    if (Array.isArray(body) && (body as Call[])[0]?.method.startsWith("alchemy_")) {
      return { body: await Promise.all((body as Call[]).map((call) => answerItself(call, network))) };
    }
    if (network !== "base-sepolia") return { status: 500, body: {} };
    const response = await fetch(chain.url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    return { body: await response.json() };
  };

  return startFakeAlchemy((ask) => (ask.kind === "tokens" ? listTokens(ask) : passOn(ask)), ALCHEMY_PORT);
}
